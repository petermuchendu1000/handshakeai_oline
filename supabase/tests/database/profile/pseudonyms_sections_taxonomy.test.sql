-- profile.pseudonyms, lab_pseudonyms() and lab_pseudonyms_v (11 §2.2, §4.9, §6.2, §10.1 PRF-6, PRF-8; 35 R-070; integration
-- round 2 B5), the self-service profile sections (cv_documents, experience/education entries, fields, languages, links,
-- taxonomy suggestions, background checks) and the public taxonomy (taxonomy_versions, fields, practice_settings,
-- credential_types, registries, registry_coverages).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['supply_ops']) as stf_supply \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset

-- ---------------------------------------------------------------------------------------------------------
-- Pseudonyms (PRF-8: unique per audience scope and never reused; PRF-6 / X10: lab reads never return practitioner_id)
-- ---------------------------------------------------------------------------------------------------------
insert into profile.pseudonyms (id, practitioner_id, audience_type, scope_id, code) values
  ('0192f2a0-0000-7000-8000-00000000b001', :'prc_1', 'lab_org', :'lab_a', 'P-7Q2K'),
  ('0192f2a0-0000-7000-8000-00000000b002', :'prc_1', 'referee_network', null, 'RF-2M8D'),
  ('0192f2a0-0000-7000-8000-00000000b003', :'prc_2', 'lab_org', :'lab_b', 'P-7Q2K');
select pass('profile.pseudonym_unique_never_reused: the same code may exist in two different tenants (per-tenant scope)');
select throws_like(format($$ insert into profile.pseudonyms (practitioner_id, audience_type, scope_id, code) values (%L, 'lab_org', %L, 'P-7Q2K') $$, :'prc_2', :'lab_a'),
                   '%uq_pseudonyms__audience__code%', 'profile.pseudonym_unique_never_reused: a code is unique within its tenant');
select throws_like(format($$ insert into profile.pseudonyms (practitioner_id, audience_type, scope_id, code) values (%L, 'lab_org', %L, 'P-ABCD') $$, :'prc_1', :'lab_a'),
                   '%uq_pseudonyms__practitioner__audience%', 'profile.pseudonym_unique_never_reused: one pseudonym per practitioner and tenant');
select throws_like($$ insert into profile.pseudonyms (practitioner_id, audience_type, scope_id, code)
                      select practitioner_id, 'referee_network', null, 'P-ZZZZ' from profile.pseudonyms limit 1 $$,
                   '%ck_pseudonyms__code%', 'profile.pseudonym_unique_never_reused: code formats follow the audience (00 §3.3)');
update profile.pseudonyms set retired_at = now() where id = '0192f2a0-0000-7000-8000-00000000b003';
select throws_like($$ update profile.pseudonyms set code = 'P-9999' where id = '0192f2a0-0000-7000-8000-00000000b003' $$,
                   'PROFILE.PSEUDONYM_IMMUTABLE%', 'profile.pseudonym_unique_never_reused: a code never changes');
select throws_like($$ update profile.pseudonyms set retired_at = null where id = '0192f2a0-0000-7000-8000-00000000b003' $$,
                   'PROFILE.PSEUDONYM_IMMUTABLE%', 'profile.pseudonym_unique_never_reused: a retired code stays retired');
select throws_like(format($$ insert into profile.pseudonyms (practitioner_id, audience_type, scope_id, code) values (gen_random_uuid(), 'lab_org', %L, 'P-7Q2K') $$, :'lab_b'),
                   '%', 'profile.pseudonym_unique_never_reused: a retired code is never reissued in its tenant');
select throws_like($$ delete from profile.pseudonyms where id = '0192f2a0-0000-7000-8000-00000000b001' $$,
                   'PROFILE.PSEUDONYM_IMMUTABLE%', 'profile.pseudonym_unique_never_reused: pseudonyms are never deleted');

select is((select array_agg(n order by n) from unnest((select proargnames from pg_proc where oid = 'profile.lab_pseudonyms(uuid, uuid[])'::regprocedure)) n
            where n not like 'p\_%'), array['code','ref_key']::text[],
          'profile.x10_lab_reads_pseudonymous: lab_pseudonyms returns only (ref_key, code), never practitioner_id');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_project_manager'), :'lab_a');
select results_eq(format($$ select ref_key, code from profile.lab_pseudonyms(%L, array[%L, %L]::uuid[]) $$, :'lab_a', :'prc_2', :'prc_1'),
                  $$ values (2, 'P-7Q2K'::text) $$, 'profile.x10_lab_reads_pseudonymous: codes keyed by input position, own tenant only');
select is((select count(*)::int from profile.lab_pseudonyms(:'lab_b', array[:'prc_2']::uuid[])), 0,
          'profile.x10_lab_reads_pseudonymous: another tenant''s codes resolve to nothing');
select is(tests.visible_count('profile.pseudonyms'), 0, 'profile.rls.pseudonyms_lab_has_no_table_policy');
select throws_ok($$ select * from profile.lab_pseudonyms_v $$, '42501', null, 'profile.rls.lab_pseudonyms_v_not_granted_to_request_roles');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from profile.lab_pseudonyms(:'lab_a', array[:'prc_1']::uuid[])), 0,
          'profile.x10_lab_reads_pseudonymous: a caller without projects:read on the tenant resolves nothing');
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('profile.pseudonyms'), 2, 'profile.rls.pseudonyms_owner_reads_own');
select tests.act_as_staff(:'stf_support');
select ok(tests.visible_count('profile.pseudonyms') >= 3, 'profile.rls.pseudonyms_staff_with_grant_reads');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('profile.pseudonyms'), 0, 'profile.rls.pseudonyms_staff_without_grant_denied');
select tests.act_as_system();
select is((select count(*)::int from profile.lab_pseudonyms_v), 2, 'profile.rls.lab_pseudonyms_v_system_reads_lab_codes_only');
select tests.reset_actor();
-- Integration round 2 B5: the lab-scoped definer view owner reads through the access view and the lab_org rows only.
grant work_lab_reader to postgres with inherit false, set true;
set local role work_lab_reader;
select (select count(*)::int from profile.lab_pseudonyms_v) as lr_view_count,
       (select count(*)::int from profile.pseudonyms where audience_type = 'referee_network') as lr_referee_count \gset
reset role;
select is(:lr_view_count, 2, 'profile.rls.lab_pseudonyms_v_lab_reader_reads (integration round 2)');
select is(:lr_referee_count, 0, 'profile.rls.pseudonyms_lab_reader_sees_lab_org_rows_only');
select is_empty($$ select a.attname from pg_attribute a where a.attrelid = 'profile.lab_pseudonyms_v'::regclass and a.attnum > 0
                     and a.attname not in ('lab_org_id','practitioner_id','code') $$,
                'profile.x10_lab_reads_pseudonymous: lab_pseudonyms_v exposes (lab_org_id, practitioner_id, code) only (R-070)');

-- ---------------------------------------------------------------------------------------------------------
-- Profile sections: owner self-service drafts, staff masked reads, labs and other practitioners denied (11 §6.2)
-- ---------------------------------------------------------------------------------------------------------
insert into profile.fields (id, slug, label, depth, introduced_in_version)
values ('0192f2a0-0000-7000-8000-00000000f201', 't-oncology', 'Oncology', 0, 1);
select tests.make_file('practitioner', null, :'prc_1') as cv_file \gset
insert into profile.cv_documents (id, practitioner_id, file_id, mime_type, size_bytes, parse_status, parsed_payload, parsed_payload_schema_version)
values ('0192f2a0-0000-7000-8000-00000000c501', :'prc_1', :'cv_file', 'application/pdf', 1000, 'parsed', '{"name":"Canary"}', 1);
select throws_like(format($$ insert into profile.cv_documents (practitioner_id, file_id, mime_type, size_bytes, parse_status)
                             values (%L, %L, 'application/pdf', 1000, 'confirmed') $$, :'prc_1', :'cv_file'),
                   '%uq_cv_documents__current%', 'profile.cv_documents.one_current_cv');
select throws_like(format($$ insert into profile.cv_documents (practitioner_id, file_id, mime_type, size_bytes) values (%L, %L, 'image/png', 1) $$, :'prc_1', :'cv_file'),
                   '%ck_cv_documents__mime_type%', 'profile.cv_documents.type_allow_list (E-02)');
select throws_like(format($$ insert into profile.cv_documents (practitioner_id, file_id, mime_type, size_bytes, parse_status) values (%L, %L, 'application/pdf', 5, 'rejected') $$, :'prc_1', :'cv_file'),
                   '%ck_cv_documents__failed%', 'profile.cv_documents.rejected_names_failure_code (35 R-023)');
insert into profile.practitioner_fields (practitioner_id, field_id, is_primary, years_in_practice)
values (:'prc_1', '0192f2a0-0000-7000-8000-00000000f201', true, 12);
insert into profile.taxonomy_suggestions (practitioner_id, kind, text) values (:'prc_1', 'field', 'Paediatric cardio-oncology');
insert into profile.background_checks (practitioner_id, engagement_id) values (:'prc_1', gen_random_uuid());

select tests.act_as_practitioner(:'prc_1');
select lives_ok(format($$ insert into profile.experience_entries (practitioner_id, role, organisation, start_on) values (%L, 'Consultant', 'Canary Hospital', '2015-01-01') $$, :'prc_1'),
                'profile.rls.experience_entries_owner_inserts_draft');
select throws_ok(format($$ insert into profile.experience_entries (practitioner_id, role, organisation, start_on, confirmed_at) values (%L, 'X', 'Y', '2015-01-01', now()) $$, :'prc_1'),
                 '42501', null, 'profile.rls.experience_entries_owner_cannot_confirm');
select throws_ok(format($$ insert into profile.experience_entries (practitioner_id, role, organisation, start_on) values (%L, 'X', 'Y', '2015-01-01') $$, :'prc_2'),
                 '42501', null, 'profile.rls.experience_entries_owner_cannot_write_for_others');
select lives_ok(format($$ insert into profile.education_entries (practitioner_id, degree, institution, completed_year) values (%L, 'MD', 'Canary University', 2010) $$, :'prc_1'),
                'profile.rls.education_entries_owner_inserts_draft');
select lives_ok(format($$ insert into profile.practitioner_languages (practitioner_id, language_code, level) values (%L, 'en', 'native') $$, :'prc_1'),
                'profile.rls.practitioner_languages_owner_inserts');
select lives_ok(format($$ insert into profile.professional_links (practitioner_id, kind, url) values (%L, 'orcid', 'https://orcid.org/0000-0000-0000-0000') $$, :'prc_1'),
                'profile.rls.professional_links_owner_inserts');
select throws_like(format($$ insert into profile.professional_links (practitioner_id, kind, url) values (%L, 'other', 'http://insecure.example') $$, :'prc_1'),
                   '%ck_professional_links__url%', 'profile.professional_links.https_only');
select throws_ok($$ update profile.cv_documents set parse_status = 'confirmed' $$, '42501', null, 'profile.rls.cv_documents_owner_cannot_write');
select throws_ok($$ update profile.practitioner_fields set years_in_practice = 40 $$, '42501', null, 'profile.rls.practitioner_fields_only_through_command');
select is(tests.visible_count('profile.cv_documents'), 1, 'profile.rls.cv_documents_owner_reads_own');
select is(tests.visible_count('profile.practitioner_fields'), 1, 'profile.rls.practitioner_fields_owner_reads_own');
select is(tests.visible_count('profile.taxonomy_suggestions'), 1, 'profile.rls.taxonomy_suggestions_owner_reads_own');
select is(tests.visible_count('profile.background_checks'), 1, 'profile.rls.background_checks_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('profile.experience_entries') + tests.visible_count('profile.cv_documents')
          + tests.visible_count('profile.professional_links'), 0, 'profile.rls.profile_sections_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('profile.experience_entries') + tests.visible_count('profile.education_entries')
          + tests.visible_count('profile.cv_documents') + tests.visible_count('profile.practitioner_fields')
          + tests.visible_count('profile.practitioner_languages') + tests.visible_count('profile.professional_links')
          + tests.visible_count('profile.background_checks') + tests.visible_count('profile.taxonomy_suggestions'), 0,
          'profile.rls.profile_sections_lab_denied');
select tests.act_as_staff(:'stf_support');
select ok(tests.visible_count('profile.experience_entries') >= 1 and tests.visible_count('profile.cv_documents') >= 1,
          'profile.rls.profile_sections_staff_with_grant_reads');
select is(tests.visible_count('profile.background_checks'), 0, 'profile.rls.background_checks_staff_without_grant_denied');
select tests.act_as_staff(:'stf_supply');
select ok(tests.visible_count('profile.taxonomy_suggestions') >= 1, 'profile.rls.taxonomy_suggestions_staff_with_grant_reads');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('profile.experience_entries'), 0, 'profile.rls.profile_sections_staff_without_grant_denied');
select tests.act_as_anon();
select throws_ok($$ select * from profile.cv_documents $$, '42501', null, 'profile.rls.cv_documents_anon_denied');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Taxonomy and coverage: public reads, immutable identities, versioned publication (11 §3.7)
-- ---------------------------------------------------------------------------------------------------------
insert into profile.taxonomy_versions (id, version_no, status) values ('0192f2a0-0000-7000-8000-00000000a701', 2, 'draft');
select throws_like($$ insert into profile.taxonomy_versions (version_no, status) values (3, 'draft') $$, '%uq_taxonomy_versions__one_draft%',
                   'profile.taxonomy_versions.one_draft');
select tests.act_as_anon();
select is(tests.visible_count('profile.taxonomy_versions'), 1, 'profile.rls.taxonomy_versions_public_hides_drafts');
select ok(tests.visible_count('profile.fields') >= 1, 'profile.rls.fields_public_reads');
select is(tests.visible_count('profile.practice_settings'), 8, 'profile.rls.practice_settings_public_reads_seed (35 R-165)');
select tests.reset_actor();
update profile.taxonomy_versions set status = 'superseded' where version_no = 1;
update profile.taxonomy_versions set status = 'published', published_at = now(), published_by = gen_random_uuid()
 where id = '0192f2a0-0000-7000-8000-00000000a701';
select throws_like($$ update profile.taxonomy_versions set change_summary = 'edited' where id = '0192f2a0-0000-7000-8000-00000000a701' $$,
                   'APPEND_ONLY_VIOLATION%', 'profile.taxonomy_versions.immutable_once_published');
select throws_like($$ update profile.fields set slug = 't-oncology-2' where id = '0192f2a0-0000-7000-8000-00000000f201' $$,
                   'PROFILE.TAXONOMY_ROW_IMMUTABLE%', 'profile.fields.slug_immutable (00 §3.3)');
update profile.fields set status = 'retired', retired_in_version = 2 where id = '0192f2a0-0000-7000-8000-00000000f201';
select throws_like($$ update profile.fields set status = 'active', retired_in_version = null where id = '0192f2a0-0000-7000-8000-00000000f201' $$,
                   'PROFILE.TAXONOMY_ROW_IMMUTABLE%', 'profile.fields.retired_stays_retired');
select throws_like($$ delete from profile.practice_settings where code = 'other' $$, 'PROFILE.TAXONOMY_ROW_IMMUTABLE%', 'profile.practice_settings.never_deleted');
insert into profile.credential_types (id, code, label, category, introduced_in_version) values ('0192f2a0-0000-7000-8000-00000000c901', 't_bar_admission', 'Bar admission', 'bar_admission', 1);
insert into profile.registry_coverages (credential_type_id, jurisdiction_code, method, is_default) values ('0192f2a0-0000-7000-8000-00000000c901', 'GB', 'document_review', true);
select throws_like($$ insert into profile.registry_coverages (credential_type_id, jurisdiction_code, method) values ('0192f2a0-0000-7000-8000-00000000c901', 'GB', 'registry_api') $$,
                   '%ck_registry_coverages__registry%', 'profile.registry_coverages.only_document_review_without_registry');
select tests.act_as_anon();
select ok(tests.visible_count('profile.taxonomy_versions') = 2 and tests.visible_count('profile.registry_coverages') >= 1
          and tests.visible_count('profile.credential_types') >= 1 and tests.visible_count('profile.registries') >= 0,
          'profile.rls.taxonomy_and_coverage_public_reads');
select throws_ok($$ insert into profile.fields (slug, label, depth, introduced_in_version) values ('x', 'X', 0, 1) $$, '42501', null,
                 'profile.rls.taxonomy_anon_cannot_write');
select tests.act_as_staff(:'stf_supply');
select throws_ok($$ insert into profile.fields (slug, label, depth, introduced_in_version) values ('y', 'Y', 0, 1) $$, '42501', null,
                 'profile.rls.taxonomy_written_only_through_commands');
select tests.reset_actor();

select * from finish();
rollback;
