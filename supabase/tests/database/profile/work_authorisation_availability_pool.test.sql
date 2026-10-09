-- profile.work_authorisations (+ texts), profile.availability, profile.minimum_rate_overrides, profile.pool_index and the
-- reporting views (11 §2.2, §3.5, §6.2, §10.1 PRF-5, PRF-7, PRF-13; C20; 35 R-008, R-126).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset

-- ---------------------------------------------------------------------------------------------------------
-- Work authorisation versions (PRF-5) and companion texts (R-126)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('profile');
insert into profile.work_authorisation_texts (details_sha256, practitioner_id, residence_region, residence_city, postal_code)
values (repeat('d', 64), :'prc_1', 'Canary Region', 'Canarytown', 'CN1 2AB');
insert into profile.work_authorisations (id, practitioner_id, version_no, residence_country, details_sha256, tax_residence_country,
  declarations, declarations_schema_version, eligibility_status, eligibility_rule_version, declared_at)
values ('0192f2a0-0000-7000-8000-00000000a001', :'prc_1', 1, 'GB', repeat('d', 64), 'GB', '[{"key":"right_to_work","accepted":true}]', 1,
        'eligible', 1, now() - interval '10 days');
select throws_like($$ update profile.work_authorisations set residence_country = 'FR' where id = '0192f2a0-0000-7000-8000-00000000a001' $$,
                   'APPEND_ONLY_VIOLATION%', 'profile.work_authorisation_versions_immutable: a version is never edited');
select throws_like(format($$ insert into profile.work_authorisations (practitioner_id, version_no, residence_country, tax_residence_country,
                             declarations, declarations_schema_version, eligibility_status, eligibility_rule_version)
                             values (%L, 2, 'FR', 'FR', '[]', 1, 'eligible', 1) $$, :'prc_1'),
                   '%uq_work_authorisations__one_current%', 'profile.work_authorisation_versions_immutable: one current version per practitioner');
update profile.work_authorisations set status = 'superseded' where id = '0192f2a0-0000-7000-8000-00000000a001';
insert into profile.work_authorisations (practitioner_id, version_no, residence_country, tax_residence_country, declarations,
  declarations_schema_version, eligibility_status, eligibility_rule_version)
values (:'prc_1', 2, 'FR', 'FR', '[]', 1, 'not_yet', 3);
select is((select count(*)::int from profile.work_authorisations where practitioner_id = :'prc_1'), 2,
          'profile.work_authorisation_versions_immutable: a move is a new current version beside the superseded one');
select throws_like($$ update profile.work_authorisations set status = 'current' where id = '0192f2a0-0000-7000-8000-00000000a001' $$,
                   'APPEND_ONLY_VIOLATION%', 'profile.work_authorisation_versions_immutable: superseded never returns to current');
select throws_like($$ delete from profile.work_authorisations where id = '0192f2a0-0000-7000-8000-00000000a001' $$,
                   '%', 'profile.work_authorisation_versions_immutable: versions are never deleted');
select tests.reset_actor();
select ok(tests.raises('truncate profile.work_authorisations'), 'profile.work_authorisation_versions_immutable: truncate is refused');
select * from tests.assert_append_only('profile.work_authorisation_texts');
select tests.act_as_retention();
select lives_ok($$ delete from profile.work_authorisation_texts where details_sha256 = repeat('d', 64) $$,
                'profile.work_authorisation_texts.retention_deletes_whole_row (R-126)');
select tests.reset_actor();
select is((select details_sha256 from profile.work_authorisations where id = '0192f2a0-0000-7000-8000-00000000a001'), repeat('d', 64)::char(64),
          'profile.work_authorisation_texts.hash_survives_erasure (00 §8.4)');
select tests.reset_actor();
insert into profile.work_authorisation_texts (details_sha256, practitioner_id, residence_city, postal_code)
values (repeat('e', 64), :'prc_2', 'Othertown', 'OT9 9ZZ');
insert into profile.work_authorisations (practitioner_id, version_no, residence_country, details_sha256, tax_residence_country, declarations,
  declarations_schema_version, eligibility_status, eligibility_rule_version)
values (:'prc_2', 1, 'GB', repeat('e', 64), 'GB', '[]', 1, 'eligible', 1);

select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('profile.work_authorisations'), 1, 'profile.rls.work_authorisations_owner_reads_own');
select is((select residence_city from profile.work_authorisation_texts), 'Othertown', 'profile.rls.work_authorisation_texts_owner_reads_own');
select tests.act_as_staff(:'stf_support');
select is((select residence_city_masked from profile.work_authorisations_masked_v where practitioner_id = :'prc_2'), 'O…',
          'profile.rls.work_authorisations_masked_v_staff_reads_masked_city');
select is((select postal_code_masked from profile.work_authorisations_masked_v where practitioner_id = :'prc_2'), 'OT…',
          'profile.rls.work_authorisations_masked_v_staff_reads_masked_postcode');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('profile.work_authorisations'), 0, 'profile.rls.work_authorisations_staff_without_grant_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('profile.work_authorisations'), 0, 'profile.rls.work_authorisations_lab_denied');
select is(tests.visible_count('profile.work_authorisation_texts'), 0, 'profile.rls.work_authorisation_texts_lab_denied');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Availability (C20, PRF-13)
-- ---------------------------------------------------------------------------------------------------------
insert into profile.availability (practitioner_id, hours_band, time_zone, working_windows_mask, preferred_engagement_types,
  min_rate_minor, min_rate_currency)
values (:'prc_1', '10_20', 'Europe/London', 127, '{ongoing}', 6000, 'USD'),
       (:'prc_2', '30_plus', 'America/New_York', null, '{}', null, null);
select throws_like(format($$ update profile.availability set time_zone = 'Mars/Olympus' where practitioner_id = %L $$, :'prc_1'),
                   'PROFILE.TIME_ZONE_INVALID%', 'profile.availability.time_zone_validated');
select throws_like(format($$ update profile.availability set min_rate_currency = null where practitioner_id = %L $$, :'prc_1'),
                   '%ck_availability__min_rate%', 'profile.min_rate_private: amount and currency are set together');
insert into profile.minimum_rate_overrides (practitioner_id, engagement_type, min_rate_minor, min_rate_currency)
values (:'prc_1', 'short', 7000, 'USD');

select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('profile.availability'), 0, 'profile.c20_availability_not_lab_visible: a lab admin reads no availability row');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_project_manager'), :'lab_a');
select is(tests.visible_count('profile.availability'), 0, 'profile.c20_availability_not_lab_visible: a lab project manager reads no availability row');
select is(tests.visible_count('profile.minimum_rate_overrides'), 0, 'profile.min_rate_private: labs read no minimum-rate override');
select tests.act_as_staff(:'stf_support');
select ok(tests.visible_count('profile.availability') >= 2, 'profile.rls.availability_staff_reads_masked');
select throws_ok($$ select min_rate_minor from profile.availability $$, '42501', null, 'profile.min_rate_private: staff never read the minimum rate');
select is(tests.visible_count('profile.minimum_rate_overrides'), 0, 'profile.min_rate_private: staff read no minimum-rate override');
select is((select count(*)::int from profile.my_minimum_rate()), 0, 'profile.min_rate_private: my_minimum_rate returns nothing to staff');
select tests.act_as_practitioner(:'prc_1');
select is((select min_rate_minor from profile.my_minimum_rate()), 6000::bigint, 'profile.min_rate_private: the owner reads their own minimum rate');
select is(tests.visible_count('profile.minimum_rate_overrides'), 1, 'profile.rls.minimum_rate_overrides_owner_reads_own');
select is(tests.visible_count('profile.availability'), 1, 'profile.rls.availability_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from profile.availability where practitioner_id = :'prc_1'), 0, 'profile.rls.availability_other_practitioner_denied');
select tests.reset_actor();
select is_empty($$ select 1 from information_schema.role_column_grants
                    where table_schema = 'profile' and table_name = 'availability' and column_name like 'min_rate%'
                      and grantee in ('authenticated','anon') $$,
                'profile.min_rate_private: no request role holds a column grant on the minimum rate');

-- ---------------------------------------------------------------------------------------------------------
-- Pool counts (PRF-7): suppressSmallN(n, 5) for every caller but staff and app_system
-- ---------------------------------------------------------------------------------------------------------
insert into profile.fields (id, slug, label, depth, introduced_in_version)
values ('0192f2a0-0000-7000-8000-00000000f101', 't-cardiology', 'Cardiology', 0, 1);
insert into profile.pool_index (practitioner_id, field_ids, is_identity_verified, is_looking, hours_band, last_paid_at)
select gen_random_uuid(), array['0192f2a0-0000-7000-8000-00000000f101'::uuid], true, true, '10_20', now() - interval '3 days'
  from generate_series(1, 3);
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_project_manager'), :'lab_a');
select results_eq($$ select matching_count, is_suppressed from profile.count_verified_pool('{"field_ids":["0192f2a0-0000-7000-8000-00000000f101"]}', '$$ || :'lab_a' || $$') $$,
                  $$ values (null::int, true) $$, 'profile.small_n_suppression: a lab caller never sees a count below 5');
select throws_ok($$ select * from profile.pool_index $$, '42501', null, 'profile.rls.pool_index_no_direct_reads');
select tests.act_as_anon();
select is((select matching_count from profile.count_verified_pool('{"field_ids":["0192f2a0-0000-7000-8000-00000000f101"]}')), null::int,
          'profile.small_n_suppression: a public caller (M-37) never sees a count below 5');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select throws_like(format($$ select * from profile.count_verified_pool('{}', %L) $$, gen_random_uuid()), 'PROFILE.FORBIDDEN%',
                   'profile.small_n_suppression: a lab caller counts only for its own tenant');
select tests.reset_actor();
insert into profile.pool_index (practitioner_id, field_ids, is_identity_verified, is_looking, hours_band, last_paid_at)
select gen_random_uuid(), array['0192f2a0-0000-7000-8000-00000000f101'::uuid], true, true, '10_20', now() - interval '3 days'
  from generate_series(1, 3);
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_project_manager'), :'lab_a');
select is((select matching_count from profile.count_verified_pool('{"field_ids":["0192f2a0-0000-7000-8000-00000000f101"]}', :'lab_a')), 6,
          'profile.small_n_suppression: counts of 5 or more are shown');
select tests.act_as_staff(:'stf_qa');
select is((select is_suppressed from profile.count_verified_pool('{"field_ids":["0192f2a0-0000-7000-8000-00000000f101"]}')), false,
          'profile.small_n_suppression: staff see unsuppressed counts');
select tests.act_as_system();
select ok(tests.visible_count('profile.pool_index') >= 6, 'profile.rls.pool_index_system_reads');
select ok((select count(*) from profile.rv_pool_by_field) >= 1, 'profile.rls.rv_pool_by_field_system_reads');
select ok((select count(*) from profile.rv_availability) >= 2, 'profile.rls.rv_availability_system_reads');
select tests.reset_actor();

-- Reporting views are app_system only and never granted to request roles (35 R-008).
select is_empty($$ select c.relname || ' ' || r.rolname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    cross join (values ('anon'),('authenticated')) r(rolname)
                   where n.nspname = 'profile' and c.relname like 'rv\_%' and has_table_privilege(r.rolname, c.oid, 'select') $$,
                'profile.rls.reporting_views_system_only (35 R-008)');

select * from finish();
rollback;
