-- Brief types, plugin versions, configurations, item imports and items (15 §2.2, §2.3, §3.1, §3.2, §3.4, §3.5, §6.2, §10.1).
-- Test IDs: work.i15_plugin_version_immutable, work.c3_config_change_requires_release (database part: a scheduled
-- configuration is a judgment change carried by a Standard release with its DR; published configurations never change),
-- work.i17_slots_bounded, work.c15_payload_erasable (item content deleted at retention, hash kept), RLS, cross-tenant.
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl_a \gset
select tests.make_staff(array['support_agent']) as sup \gset

-- Seeded catalogue (15 §2.3.7, 35 R-009).
select set_eq($$ select code from work.brief_types $$,
              array['pairwise','ranked','rubric_grade','rubric_author','reference_response','code','composite'],
              'work.brief_types: the seven seeded types of 15 §2.3.7');
select is((select string_agg(code, ',' order by code) from work.brief_types where mobile_capable), 'pairwise,rubric_grade',
          'work.brief_types: Mobile OK types at MVP (15 Q-13)');
select throws_like($$ insert into work.brief_types (code, ui_label_key, allowed_purposes, available_from) values ('Bad Code', 'x.y', '{production}', 'mvp') $$,
                   '%ck_brief_types__code_format%', 'work.brief_types: codes are a format, not a list');
select lives_ok($$ insert into work.brief_types (code, ui_label_key, allowed_purposes, available_from) values ('lab_custom_eval', 'brief_type.lab_custom_eval', '{production}', 'v1') $$,
                'work.brief_types: a new type is a row, not a migration (15 §2.3)');
select throws_like($$ insert into work.brief_types (code, ui_label_key, allowed_purposes, available_from) values ('other_type', 'x.y', '{grading}', 'mvp') $$,
                   '%ck_brief_types__purposes%', 'work.brief_types: purposes come from the closed list (35 R-010)');

-- I15: plugin versions are immutable except status.
select tests.wrk_type_version('pairwise') as btv \gset
select throws_like(format('update work.brief_type_versions set answer_schema = ''{"type":"array"}'' where id = %L', :'btv'),
                   'WORK.PLUGIN_HASH_CHANGED%', 'work.i15_plugin_version_immutable: schemas never change');
select throws_like(format('update work.brief_type_versions set plugin_sha256 = repeat(''0'', 64) where id = %L', :'btv'),
                   'WORK.PLUGIN_HASH_CHANGED%', 'work.i15_plugin_version_immutable: the hash never changes');
select throws_like(format('delete from work.brief_type_versions where id = %L', :'btv'), 'WORK.PLUGIN_VERSION_IMMUTABLE%',
                   'work.i15_plugin_version_immutable: versions are never deleted');
select lives_ok(format('update work.brief_type_versions set status = ''deprecated'' where id = %L', :'btv'),
                'work.i15_plugin_version_immutable: status moves');
update work.brief_type_versions set status = 'active' where id = :'btv';
select throws_like(format($f$insert into work.brief_type_versions (brief_type_id, version, plugin_sha256, content_schema, config_schema, answer_schema,
                        measures, question_kinds, artefact_kinds, anchor_kinds, renderer_key, validator_key, release)
                      select brief_type_id, '1.0.0', repeat('1', 64), '{}', '{}', '{}', '{}', '{}', '{}', '{}', 'pairwise@1', 'pairwise@1', 'r'
                        from work.brief_type_versions where id = %L$f$, :'btv'),
                   '%uq_brief_type_versions__type_version%', 'work.i15_plugin_version_immutable: a version is registered once');

-- C3: configuration publication rules.
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select tests.wrk_config(:'lab_b', :'btv') as bcv_b \gset
select throws_like(format('update work.brief_config_versions set estimate_max_seconds = 9999 where id = %L', :'bcv'), 'WORK.CONFIG_IMMUTABLE%',
                   'work.c3_config_change_requires_release: a published configuration never changes');
select throws_like(format($f$insert into work.brief_config_versions (lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id,
                        version_no, status, config, config_schema_version, config_sha256, estimate_min_seconds, estimate_max_seconds)
                      select lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, 2, 'published', config, 1, config_sha256, 600, 1200
                        from work.brief_config_versions where id = %L$f$, :'bcv'),
                   'WORK.INVALID_TRANSITION%', 'work.c3_config_change_requires_release: a configuration starts as a draft');
insert into work.brief_config_versions (id, lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, version_no, config,
                                        config_schema_version, config_sha256, estimate_min_seconds, estimate_max_seconds)
select '0192f2a0-0000-7000-8000-0000000bc002', lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, 2, config, 1,
       config_sha256, 600, 1500 from work.brief_config_versions where id = :'bcv';
select throws_like($$ update work.brief_config_versions set status = 'scheduled', change_class = 'judgment', published_at = now(),
                        published_by = gen_random_uuid(), effective_at = now() + interval '7 days'
                      where id = '0192f2a0-0000-7000-8000-0000000bc002' $$,
                   '%ck_brief_config_versions__scheduled%', 'work.c3_config_change_requires_release: a judgment change waits for a Standard release and its DR');
select lives_ok($$ update work.brief_config_versions set status = 'scheduled', change_class = 'judgment', published_at = now(),
                        published_by = gen_random_uuid(), effective_at = now() + interval '7 days', standard_release_id = gen_random_uuid(),
                        decision_record_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-0000000bc002' $$,
                'work.c3_config_change_requires_release: scheduled behind the release');
select throws_like($$ update work.brief_config_versions set status = 'published' where id = '0192f2a0-0000-7000-8000-0000000bc002' $$,
                   '%uq_bcv__one_published%', 'work.c3_config_change_requires_release: the previous version is superseded first (one published per scope)');
select throws_like($$ update work.brief_config_versions set mobile_ok = true where id = '0192f2a0-0000-7000-8000-0000000bc002' $$,
                   'WORK.CONFIG_IMMUTABLE%', 'work.c3_config_change_requires_release: a scheduled configuration is frozen');
select lives_ok($$ update work.brief_config_versions set status = 'draft', standard_release_id = null, decision_record_id = null,
                        change_class = null, published_at = null, published_by = null, effective_at = null
                      where id = '0192f2a0-0000-7000-8000-0000000bc002' $$,
                'work.c3_config_change_requires_release: a withdrawn release returns the configuration to draft');
select lives_ok($$ update work.brief_config_versions set mobile_ok = true where id = '0192f2a0-0000-7000-8000-0000000bc002' $$,
                'work.brief_config_versions: Mobile OK on a mobile-capable type (D-68)');
select tests.wrk_type_version('ranked') as btv_r \gset
select throws_like(format($f$insert into work.brief_config_versions (lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, version_no,
                        config, config_schema_version, config_sha256, estimate_min_seconds, estimate_max_seconds, mobile_ok)
                      select %L, 'engagement', gen_random_uuid(), brief_type_id, id, 1, '{}', 1, repeat('c', 64), 600, 1200, true
                        from work.brief_type_versions where id = %L$f$, :'lab_a', :'btv_r'),
                   'WORK.MOBILE_NOT_SUPPORTED%', 'work.brief_config_versions: Mobile OK only on mobile-capable types (D-68)');

-- Items: slots, content deletion, tenant rule.
select tests.wrk_item(:'bcv', 2::smallint) as itm \gset
select tests.wrk_item(:'bcv_b') as itm_b \gset
select throws_like(format('update work.items set authorings_reserved = 3 where id = %L', :'itm'), '%ck_items__slots%',
                   'work.i17_slots_bounded: reserved slots never exceed required authorings');
select throws_like(format('update work.items set authorings_reserved = -1 where id = %L', :'itm'), '%ck_items__slots%',
                   'work.i17_slots_bounded: reserved slots never go negative');
select throws_like(format('update work.items set content_manifest = ''{"schema":"item-content/1","artefacts":[]}'' where id = %L', :'itm'),
                   'WORK.ITEM_CHANGED_AFTER_IMPORT%', 'work.items: content never changes under work');
select throws_like(format($f$insert into work.items (pool_type, pool_id, brief_type_id, brief_config_version_id, content_manifest,
                        content_schema_version, content_sha256) select 'engagement', gen_random_uuid(), brief_type_id, id, '{}', 1, repeat('f', 64)
                        from work.brief_config_versions where id = %L$f$, :'bcv'),
                   '%ck_items__%', 'work.items: only platform sets have no tenant');
update work.items set status = 'in_work' where id = :'itm';
update work.items set status = 'authored' where id = :'itm';
update work.items set status = 'finalised' where id = :'itm';
select tests.act_as_retention();
select throws_like(format('update work.items set content_manifest = null where id = %L', :'itm'), '%',
                   'work.c15_payload_erasable: content goes only together with the content_deleted state');
select lives_ok(format('update work.items set content_manifest = null, status = ''content_deleted'', content_deleted_at = now() where id = %L', :'itm'),
                'work.c15_payload_erasable: the retention executor deletes item content');
select tests.reset_actor();
select is((select content_sha256 from work.items where id = :'itm'), repeat('f', 64)::char(64),
          'work.c15_payload_erasable: the content hash stays as proof (L-13 "Content deleted on …")');
select throws_like(format('update work.items set status = ''queued'' where id = %L', :'itm'), 'WORK.INVALID_TRANSITION%',
                   'work.items: deleted content never returns to the queue');

-- Imports.
insert into work.item_imports (lab_org_id, project_id, engagement_id, brief_config_version_id, source, source_file_id, idempotency_key)
values (:'lab_a', gen_random_uuid(), gen_random_uuid(), :'bcv', 'upload', gen_random_uuid(), 'sha-of-file-1'),
       (:'lab_b', gen_random_uuid(), gen_random_uuid(), :'bcv_b', 'upload', gen_random_uuid(), 'sha-of-file-1');
select throws_like(format($f$insert into work.item_imports (lab_org_id, project_id, engagement_id, brief_config_version_id, source, source_file_id, idempotency_key)
                      values (%L, gen_random_uuid(), gen_random_uuid(), %L, 'upload', gen_random_uuid(), 'sha-of-file-1')$f$, :'lab_a', :'bcv'),
                   '%uq_item_imports__idem%', 'work.item_imports: the same file imports once (idempotency key)');
select throws_like(format($f$insert into work.item_imports (lab_org_id, project_id, engagement_id, brief_config_version_id, source, source_file_id, idempotency_key)
                      values (%L, gen_random_uuid(), gen_random_uuid(), %L, 'upload', gen_random_uuid(), 'k2')$f$, :'lab_a', :'bcv_b'),
                   '%fk_item_imports__brief_config_version_id%', 'work.item_imports: the configuration belongs to the same tenant');
select throws_like($$ update work.item_imports set status = 'completed' where idempotency_key = 'sha-of-file-1' $$,
                   'WORK.INVALID_TRANSITION%', 'work.item_imports: received imports are validated first');

-- RLS
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from work.items), 1, 'work.rls.items_tenant_content_reads_own');
select is((select count(*)::int from work.brief_config_versions), 2, 'work.rls.brief_config_versions_tenant_reads_own');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from work.items), 0, 'work.rls.items_tenant_without_content_read_denied');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is((select count(*)::int from work.item_imports), 1, 'work.rls.item_imports_tenant_reads_own');
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from work.items), 0, 'work.rls.items_practitioner_without_brief_denied');
select ok((select count(*)::int from work.brief_types) = 8, 'work.rls.brief_types_authenticated_reads_catalogue');
select tests.act_as_staff(:'dl_a');
select is((select count(*)::int from work.items), 1, 'work.rls.items_staff_scoped_reads_client_only');
select tests.act_as_staff(:'sup');
select is((select count(*)::int from work.items), 0, 'work.rls.items_staff_without_grant_denied');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('work.items', :'lab_a', :'lab_b');

select * from finish();
rollback;
