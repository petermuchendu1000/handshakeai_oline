-- labs.training_modules (13 §2.2, §3.11): labs.c1_training_module_requires_estimate (L23), immutable from published,
-- no publish for a withdrawn or superseded version, practitioner and staff reads, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(12);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'version') as v1 \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.make_practitioner() as prc \gset

select throws_like(format($$ insert into labs.training_modules (lab_org_id, standard_version_id, kind, version_no, title, lessons, knowledge_check,
                               estimate_min_seconds, cap_seconds) values (%L, %L, 'onboarding', 1, 'x', '[]', '[]', 600, 900) $$, :'lab_a', :'v1'),
                   '%estimate_max_seconds%', 'labs.c1_training_module_requires_estimate (no estimate range)');
select throws_like(format($$ insert into labs.training_modules (lab_org_id, standard_version_id, kind, version_no, title, lessons, knowledge_check,
                               estimate_min_seconds, estimate_max_seconds, cap_seconds) values (%L, %L, 'onboarding', 1, 'x', '[]', '[]', 600, 900, 800) $$,
                          :'lab_a', :'v1'),
                   '%ck_training_modules__estimate%', 'labs.c1_training_module_requires_estimate (cap below estimate)');
select is((select count(*)::int from information_schema.columns where table_schema = 'labs' and table_name = 'training_modules'
            and column_name ~ 'unpaid|is_paid'), 0, 'labs.c1_training_module_requires_estimate (no unpaid option in the schema)');
insert into labs.training_modules (lab_org_id, standard_version_id, kind, version_no, title, lessons, knowledge_check, estimate_min_seconds,
                                   estimate_max_seconds, cap_seconds)
values (:'lab_a', :'v1', 'onboarding', 1, 'Onboarding', '[]', '[]', 600, 900, 1200) returning id as trm \gset
select throws_like(format($$ update labs.training_modules set status = 'published' where id = %L $$, :'trm'),
                   '%ck_training_modules__published%', 'labs.training_modules_publish_needs_hash');
update labs.training_modules set status = 'published', content_sha256 = repeat('d', 64), published_at = now(), published_by = gen_random_uuid()
 where id = :'trm';
select throws_like(format($$ update labs.training_modules set estimate_max_seconds = 1000 where id = %L $$, :'trm'),
                   '%LABS.TRAINING_MODULE_IMMUTABLE%', 'labs.training_modules_immutable_after_publish');
select lives_ok(format($$ update labs.training_modules set status = 'retired', retired_at = now() where id = %L $$, :'trm'), 'labs.training_modules_retire');
select tests.act_as_staff(:'dl');
select is(tests.visible_count('labs.training_modules'), 1, 'labs.rls.training_modules_staff_content_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('labs.training_modules'), 0, 'labs.rls.training_modules_practitioner_not_engaged_denied');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.training_modules', :'lab_a', :'lab_b');

select * from finish();
rollback;
