-- content.consents (+ consents_masked_v), media_assets, article_feedback, update_subscriptions, benchmarks,
-- benchmark_versions, benchmark_results, diligence_documents, document_requests, document_request_items, press_requests,
-- the Open Floor tables (v2) and content.rv_press_requests (23 §2.2, §3.4–§3.10, §6.2, §10.1 CNT-6–CNT-11; C11, C13, C16,
-- C21; 35 R-161, 34 §6.3).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['content_designer']) as stf_comms \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.practitioner_user(:'prc_1') as prc1_user \gset
-- 23's staff read is `content_records:read` (20261009000000), seeded for content_designer; qa_lead holds only the
-- tenant-content code `content:read`, which opens no content.* row.

-- ---------------------------------------------------------------------------------------------------------
-- Consents (C11, C13, C21; 35 R-161) and media (CNT-6)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('content');
insert into content.consents (id, consent_type, subject_kind, practitioner_id, scope, consent_text_sha256, granted_via)
values ('0192f2a0-0000-7000-8000-00000000b101', 'named_to_client', 'practitioner', :'prc_1', jsonb_build_object('lab_org_id', :'lab_a'), repeat('a', 64), 'in_app'),
       ('0192f2a0-0000-7000-8000-00000000b102', 'monitoring_policy_ack', 'practitioner', :'prc_1', '{"legal_document_version_id":"lgv_x"}', repeat('b', 64), 'in_app'),
       ('0192f2a0-0000-7000-8000-00000000b103', 'open_door_press', 'practitioner', :'prc_2', '{"fields":[]}', repeat('c', 64), 'in_app');
insert into content.consents (id, consent_type, subject_kind, lab_org_id, scope, consent_text_sha256, granted_via)
values ('0192f2a0-0000-7000-8000-00000000b104', 'client_logo', 'lab_org', :'lab_a', '{}', repeat('d', 64), 'lab_admin_in_portal');
select tests.reset_actor();
select tests.make_file('staff') as evidence_file \gset
select tests.act_as_writer('content');
insert into content.consents (id, consent_type, subject_kind, external_person_name, external_person_email, scope, consent_text_sha256, granted_via, evidence_file_id)
values ('0192f2a0-0000-7000-8000-00000000b105', 'story_portrait', 'external_person', 'Canary Person', 'canary.person@example.test', '{}', repeat('e', 64),
        'signed_form', :'evidence_file');
select throws_like($$ insert into content.consents (consent_type, subject_kind, practitioner_id, scope, consent_text_sha256, granted_via)
                      values ('named_to_client', 'practitioner', gen_random_uuid(), '{}', repeat('a', 64), 'in_app') $$,
                   '%ck_consents__named_to_client%', 'content.client_name_requires_consent: named_to_client is per client (35 R-161)');
select throws_like($$ insert into content.consents (consent_type, subject_kind, practitioner_id, scope, consent_text_sha256, granted_via)
                      values ('client_logo', 'practitioner', gen_random_uuid(), '{}', repeat('a', 64), 'in_app') $$,
                   '%ck_consents__type_subject%', 'content.client_name_requires_consent: a client logo consent comes from the lab');
select throws_like($$ insert into content.consents (consent_type, subject_kind, scope, consent_text_sha256, granted_via)
                      values ('story_quote', 'external_person', '{}', repeat('a', 64), 'email_confirmation') $$,
                   '%ck_consents__external_person%', 'content.named_person_requires_consent: an external person''s consent has evidence');
select throws_like($$ update content.consents set scope = '{"fields":["all"]}' where id = '0192f2a0-0000-7000-8000-00000000b103' $$,
                   'CONTENT.CONSENT_IMMUTABLE%', 'content.named_person_requires_consent: the grant facts of a consent never change');
update content.consents set status = 'revoked', revoked_at = now(), withdrawal_due_at = now() + interval '7 days', revoke_reason = null
 where id = '0192f2a0-0000-7000-8000-00000000b103';
select throws_like($$ update content.consents set status = 'active', revoked_at = null where id = '0192f2a0-0000-7000-8000-00000000b103' $$,
                   '%', 'content.revocation_retires_content: a revoked consent stays revoked');
update content.consents set external_person_email = null where id = '0192f2a0-0000-7000-8000-00000000b105';
select throws_like($$ update content.consents set external_person_name = 'Someone Else' where id = '0192f2a0-0000-7000-8000-00000000b105' $$,
                   'CONTENT.CONSENT_IMMUTABLE%', 'content.consents.external_columns_may_only_be_erased');
select throws_like($$ insert into content.media_assets (kind, file_id, alt_text, rights) values ('portrait', gen_random_uuid(), 'Portrait of a practitioner', 'owned') $$,
                   '%ck_media_assets__consent%', 'content.named_person_requires_consent: a portrait relies on a consent');
select throws_like($$ insert into content.media_assets (kind, file_id, alt_text, rights) values ('logo', gen_random_uuid(), 'Client logo', 'licensed') $$,
                   '%ck_media_assets__consent%', 'content.client_name_requires_consent: a client logo relies on the lab''s consent');
select throws_like($$ insert into content.media_assets (kind, file_id, alt_text, rights, consent_id) values ('video', gen_random_uuid(), 'Interview', 'consented',
                        '0192f2a0-0000-7000-8000-00000000b105') $$,
                   '%ck_media_assets__accessible%', 'content.media_assets.video_has_transcript_and_captions');
insert into content.media_assets (id, kind, file_id, alt_text, rights, consent_id)
values ('0192f2a0-0000-7000-8000-00000000b201', 'portrait', gen_random_uuid(), 'Portrait of Canary Person', 'consented', '0192f2a0-0000-7000-8000-00000000b105');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('content.consents', :'lab_a', :'lab_b');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('content.consents'), 2, 'content.rls.consents_owner_reads_own');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('content.consents'), 1, 'content.rls.consents_lab_admin_reads_org_consents');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('content.consents'), 0, 'content.rls.consents_lab_without_permission_denied');
select tests.act_as_staff(:'stf_comms');
select is((select external_person_name from content.consents_masked_v where id = '0192f2a0-0000-7000-8000-00000000b105'), 'C…',
          'content.rls.consents_masked_v_masks_external_person');
select is(tests.visible_count('content.consents'), 5, 'content.rls.consents_staff_with_grant_reads');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('content.consents'), 0, 'content.rls.consents_staff_without_grant_denied');
select tests.act_as_anon();
select is(tests.visible_count('content.media_assets'), 0, 'content.rls.media_assets_public_only_when_used_by_published_content');
select throws_ok($$ select * from content.consents $$, '42501', null, 'content.rls.consents_anon_denied');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Feedback and subscriptions
-- ---------------------------------------------------------------------------------------------------------
insert into content.documents (id, type, route, audience, source_path, owner_staff_id, review_by_on, status, first_published_at, help_category)
values ('0192f2a0-0000-7000-8000-00000000b301', 'help_article', '/help/practitioners/pay', 'practitioner', 'content/help_article/pay.mdx', gen_random_uuid(),
        current_date + 30, 'published', now(), 'pay_tax');
insert into content.document_versions (id, document_id, version_no, git_commit_sha, source_sha256, compiled_sha256, release, title, frontmatter,
  frontmatter_schema_version, body_text, lint_result, lint_rule_version, approved_by_staff_id, published_at, media_asset_ids)
values ('0192f2a0-0000-7000-8000-00000000b302', '0192f2a0-0000-7000-8000-00000000b301', 1, repeat('a', 40), repeat('a', 64), repeat('b', 64), 'rel-1',
        'When you are paid', '{}', 1, 'Pay schedule', '{}', 1, gen_random_uuid(), now(), array['0192f2a0-0000-7000-8000-00000000b201'::uuid]);
select tests.act_as_writer('content');
insert into content.article_feedback (document_version_id, surface, is_helpful, session_hash)
values ('0192f2a0-0000-7000-8000-00000000b302', 'public', true, repeat('1', 64));
select throws_like($$ insert into content.article_feedback (document_version_id, surface, is_helpful, session_hash)
                      values ('0192f2a0-0000-7000-8000-00000000b302', 'public', false, repeat('1', 64)) $$,
                   '%uq_article_feedback__version_session%', 'content.article_feedback.one_vote_per_session');
insert into content.update_subscriptions (topic, user_id, email_sha256, status, confirmed_at) values ('research', :'prc1_user', repeat('2', 64), 'active', now());
insert into content.update_subscriptions (topic, email, email_sha256) values ('subprocessors', 'canary.reader@example.test', repeat('3', 64));
select throws_like($$ insert into content.update_subscriptions (topic, email_sha256) values ('ownership', repeat('4', 64)) $$,
                   '%ck_update_subscriptions__email%', 'content.update_subscriptions.email_required_without_user');
update content.update_subscriptions set status = 'unsubscribed', unsubscribed_at = now() where email_sha256 = repeat('3', 64);
select tests.reset_actor();
select * from tests.assert_append_only('content.article_feedback');
select tests.act_as_anon();
select is(tests.visible_count('content.media_assets'), 1, 'content.rls.media_assets_public_reads_used_assets');
select throws_ok($$ select * from content.article_feedback $$, '42501', null, 'content.rls.article_feedback_anon_denied');
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('content.update_subscriptions'), 1, 'content.rls.update_subscriptions_owner_reads_own');
select tests.act_as_retention();
select lives_ok($$ delete from content.update_subscriptions where status = 'unsubscribed' $$, 'content.update_subscriptions.retention_deletes_unsubscribed');
select is((select count(*)::int from content.update_subscriptions), 0, 'content.update_subscriptions.retention_sees_unsubscribed_only');
select lives_ok($$ delete from content.article_feedback $$, 'content.article_feedback.retention_deletes_after_13_months');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Benchmarks (CNT-7, CNT-8)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('content');
insert into content.benchmarks (id, slug, title, task_family, description, licence, owner_staff_id)
values ('0192f2a0-0000-7000-8000-00000000b401', 'clinical-reasoning', 'Clinical reasoning', 'rubric_grading', 'A benchmark.', 'CC-BY-4.0', gen_random_uuid());
insert into content.benchmark_versions (id, benchmark_id, version_no, method_version, scoring_spec, scoring_spec_schema_version, item_count, uses_client_data,
  is_dataset_public, dataset_file_id, dataset_sha256, min_n_items)
values ('0192f2a0-0000-7000-8000-00000000b402', '0192f2a0-0000-7000-8000-00000000b401', 1, 'AGR-1', '{"metrics":[{"key":"accuracy"}]}', 1, 200, true, true,
        gen_random_uuid(), repeat('5', 64), 50);
select throws_like($$ insert into content.benchmark_results (benchmark_version_id, subject_kind, subject_name, metric_key, value, n_items, n_raters, source, definition_ref, evaluated_on)
                      values ('0192f2a0-0000-7000-8000-00000000b402', 'expert_panel', 'Expert panel', 'accuracy', 0.8, 100, 3, 'measured_by_us', 'AGR-1', current_date) $$,
                   '%ck_benchmark_results__human_aggregate%', 'content.no_individual_human_rows: expert rows aggregate at least 5 raters');
select throws_like($$ insert into content.benchmark_results (benchmark_version_id, subject_kind, subject_name, metric_key, value, n_items, source, definition_ref, evaluated_on)
                      values ('0192f2a0-0000-7000-8000-00000000b402', 'individual', 'Dr Canary', 'accuracy', 0.8, 100, 'measured_by_us', 'AGR-1', current_date) $$,
                   '%ck_benchmark_results__subject_kind%', 'content.no_individual_human_rows: no individual human is ever a leaderboard row');
select throws_like($$ insert into content.benchmark_results (benchmark_version_id, subject_kind, subject_name, metric_key, value, n_items, source, definition_ref, evaluated_on)
                      values ('0192f2a0-0000-7000-8000-00000000b402', 'model', 'Model X', 'accuracy', 0.8, 10, 'reported_by_vendor', 'AGR-1', current_date) $$,
                   'CONTENT.N_TOO_SMALL%', 'content.benchmark_results.n_meets_version_minimum');
select throws_like($$ insert into content.benchmark_results (benchmark_version_id, subject_kind, subject_name, metric_key, value, ci_low, ci_high, n_items, source, definition_ref, evaluated_on)
                      values ('0192f2a0-0000-7000-8000-00000000b402', 'model', 'Model X', 'accuracy', 0.8, 0.85, 0.9, 100, 'measured_by_us', 'AGR-1', current_date) $$,
                   '%ck_benchmark_results__ci%', 'content.benchmark_results.ci_brackets_value');
insert into content.benchmark_results (benchmark_version_id, subject_kind, subject_name, metric_key, value, ci_low, ci_high, n_items, n_raters, source, definition_ref, evaluated_on)
values ('0192f2a0-0000-7000-8000-00000000b402', 'expert_ceiling', 'Expert ceiling', 'accuracy', 0.9, 0.85, 0.95, 100, 7, 'measured_by_us', 'AGR-1', current_date);
select throws_like($$ update content.benchmark_versions set status = 'published', method_document_id = '0192f2a0-0000-7000-8000-00000000b301', released_on = current_date
                      where id = '0192f2a0-0000-7000-8000-00000000b402' $$,
                   '%ck_benchmark_versions__client_data_consent%', 'content.client_data_dataset_requires_consent: a public dataset built on client data needs the client''s consent (D-80)');
update content.benchmark_versions set status = 'published', method_document_id = '0192f2a0-0000-7000-8000-00000000b301', released_on = current_date,
       client_consent_ids = array['0192f2a0-0000-7000-8000-00000000b104'::uuid] where id = '0192f2a0-0000-7000-8000-00000000b402';
select throws_like($$ insert into content.benchmark_results (benchmark_version_id, subject_kind, subject_name, metric_key, value, n_items, source, definition_ref, evaluated_on)
                      values ('0192f2a0-0000-7000-8000-00000000b402', 'model', 'Model Y', 'accuracy', 0.7, 100, 'measured_by_us', 'AGR-1', current_date) $$,
                   'CONTENT.BENCHMARK_VERSION_FROZEN%', 'content.benchmark_results_immutable: no result is added after publication');
select throws_like($$ update content.benchmark_versions set item_count = 300 where id = '0192f2a0-0000-7000-8000-00000000b402' $$,
                   'CONTENT.BENCHMARK_VERSION_FROZEN%', 'content.benchmark_results_immutable: a published version is frozen');
update content.benchmark_versions set status = 'retracted', retraction_note = 'Scoring error found.' where id = '0192f2a0-0000-7000-8000-00000000b402';
update content.benchmarks set status = 'published', current_version_id = '0192f2a0-0000-7000-8000-00000000b402' where id = '0192f2a0-0000-7000-8000-00000000b401';
select tests.reset_actor();
select * from tests.assert_append_only('content.benchmark_results');
select tests.act_as_anon();
select is(tests.visible_count('content.benchmark_results'), 1, 'content.rls.benchmark_results_public_reads_including_retracted_rows');
select is(tests.visible_count('content.benchmark_versions'), 1, 'content.rls.benchmark_versions_public_reads');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Diligence (C16, CNT-10) and press (C21, CNT-11)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('content');
insert into content.diligence_documents (id, series_key, category, title, version_label, status_line, access_mode, owner_staff_id, status, expected_on)
values ('0192f2a0-0000-7000-8000-00000000b501', 'soc2_status', 'security_attestation', 'SOC 2 status', '2026-10', 'SOC 2: not started', 'public',
        gen_random_uuid(), 'pending', current_date + 365);
insert into content.diligence_documents (id, series_key, category, title, version_label, status_line, access_mode, owner_staff_id, status, file_id)
values ('0192f2a0-0000-7000-8000-00000000b502', 'security_policy', 'policy', 'Security policy', 'v1', 'Current', 'nda_request', gen_random_uuid(), 'current', gen_random_uuid());
select throws_like($$ insert into content.diligence_documents (series_key, category, title, version_label, status_line, access_mode, owner_staff_id, status)
                      values ('insurance', 'insurance', 'Insurance', 'v1', 'In place', 'public', gen_random_uuid(), 'pending') $$,
                   '%ck_diligence_documents__pending%', 'content.attestation_status_matches_register: a pending document states its expected date (C16)');
select throws_like($$ update content.diligence_documents set status_line = 'SOC 2 Type II: certified' where id = '0192f2a0-0000-7000-8000-00000000b502' $$,
                   'CONTENT.DILIGENCE_IMMUTABLE%', 'content.diligence_documents.current_rows_immutable');
insert into content.document_requests (id, ref, requester_kind, lab_org_id, requester_user_id, request_type, nda_status, status, due_at)
values ('0192f2a0-0000-7000-8000-00000000b601', 'DQ-7K2QMA', 'lab_member', :'lab_a', tests.lab_admin(:'lab_a'), 'documents', 'pending', 'nda_pending', now() + interval '5 days');
insert into content.document_request_items (document_request_id, diligence_document_id) values ('0192f2a0-0000-7000-8000-00000000b601', '0192f2a0-0000-7000-8000-00000000b502');
select throws_like($$ update content.document_request_items set released_at = now() where document_request_id = '0192f2a0-0000-7000-8000-00000000b601' $$,
                   'CONTENT.NDA_REQUIRED%', 'content.nda_documents_require_signed_nda: an NDA document is never released before the NDA is signed');
select throws_like($$ update content.document_requests set status = 'fulfilled', fulfilled_at = now() where id = '0192f2a0-0000-7000-8000-00000000b601' $$,
                   '%ck_document_requests__nda%', 'content.nda_documents_require_signed_nda: a request is not fulfilled while its NDA is outstanding');
update content.document_requests set nda_status = 'signed', status = 'in_progress' where id = '0192f2a0-0000-7000-8000-00000000b601';
select lives_ok($$ update content.document_request_items set released_at = now() where document_request_id = '0192f2a0-0000-7000-8000-00000000b601' $$,
                'content.nda_documents_require_signed_nda: release follows the signed NDA');
insert into content.press_requests (id, ref, request_kind, name, outlet, email, topic, ack_due_at)
values ('0192f2a0-0000-7000-8000-00000000b701', 'OD-3XH9PQ', 'open_door', 'Canary Journalist', 'Canary Times', 'journalist@example.test', 'AI evaluation work', now() + interval '1 day');
select throws_like($$ update content.press_requests set status = 'declined', decline_reason = 'unfavourable_outlet' where id = '0192f2a0-0000-7000-8000-00000000b701' $$,
                   '%ck_press_requests__decline_reason%', 'content.open_door_no_reply_tracking: a request is never declined for the outlet''s stance (C21)');
select throws_like($$ update content.press_requests set status = 'forwarded' where id = '0192f2a0-0000-7000-8000-00000000b701' $$,
                   '%ck_press_requests__forwarded%', 'content.press_requests.forwarded_records_when_and_how_many');
update content.press_requests set status = 'forwarded', acknowledged_at = now(), forwarded_at = now(), forwarded_count = 2 where id = '0192f2a0-0000-7000-8000-00000000b701';
select tests.reset_actor();
select is_empty($$ select a.attname from pg_attribute a where a.attrelid = 'content.press_requests'::regclass and a.attnum > 0 and not a.attisdropped
                     and a.attname ~ '(repl|respond|response|contacted|practitioner_id)' $$,
                'content.open_door_no_reply_tracking: no column records who replied or which practitioner was contacted (CNT-11)');
select * from tests.assert_cross_tenant_denied('content.document_requests', :'lab_a', :'lab_b');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_security_reviewer'), :'lab_a');
select is(tests.visible_count('content.document_requests') + tests.visible_count('content.document_request_items'), 2,
          'content.rls.document_requests_tenant_reads_own_org');
select is(tests.visible_count('content.diligence_documents'), 2, 'content.rls.diligence_documents_lab_reads_metadata');
select is(tests.visible_count('content.press_requests'), 0, 'content.rls.press_requests_lab_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is(tests.visible_count('content.document_request_items'), 0, 'content.rls.document_request_items_other_tenant_denied');
select tests.act_as_anon();
select is(tests.visible_count('content.diligence_documents'), 1, 'content.rls.diligence_documents_public_reads_public_only');
select tests.act_as_staff(:'stf_sec');
select is(tests.visible_count('content.document_requests'), 1, 'content.rls.document_requests_staff_with_grant_reads');
select tests.act_as_staff(:'stf_comms');
select is(tests.visible_count('content.press_requests'), 1, 'content.rls.press_requests_staff_with_grant_reads');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('content.press_requests') + tests.visible_count('content.document_requests'), 0, 'content.rls.requests_staff_without_grant_denied');
select tests.act_as_system();
select is((select forwarded_count from content.rv_press_requests), 2, 'content.rls.rv_press_requests_system_reads (LG-PRESS-FORWARDED)');
select tests.act_as_staff(:'stf_comms');
select throws_ok($$ select * from content.rv_press_requests $$, '42501', null, 'content.rls.rv_press_requests_system_only (35 R-008)');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Open Floor (v2): erasable bodies, removal only through moderation
-- ---------------------------------------------------------------------------------------------------------
insert into content.floor_threads (id, field_id, title, author_practitioner_id) values ('0192f2a0-0000-7000-8000-00000000b801', gen_random_uuid(), 'A question', :'prc_1');
insert into content.floor_post_texts (text_sha256, salt, body, author_practitioner_id)
select encode(sha256(s || convert_to(b, 'UTF8')), 'hex'), s, b, :'prc_1' from (select decode(repeat('02', 16), 'hex') s, 'Post body'::text b) x;
insert into content.floor_posts (thread_id, author_practitioner_id, body_sha256)
select '0192f2a0-0000-7000-8000-00000000b801', :'prc_1', text_sha256 from content.floor_post_texts;
select throws_like($$ update content.floor_threads set status = 'removed' where id = '0192f2a0-0000-7000-8000-00000000b801' $$,
                   '%ck_floor_threads__removed%', 'content.floor_threads.removal_only_through_moderation (C12)');
select throws_like($$ insert into content.floor_post_texts (text_sha256, salt, body, author_practitioner_id) values (repeat('0', 64), decode(repeat('03', 16), 'hex'), 'x', gen_random_uuid()) $$,
                   '%ck_floor_post_texts__hash%', 'content.floor_post_texts.hash_binds_body');
select * from tests.assert_append_only('content.floor_post_texts');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('content.floor_posts') + tests.visible_count('content.floor_post_texts'), 2, 'content.rls.floor_posts_practitioners_read_visible');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('content.floor_threads') + tests.visible_count('content.floor_posts'), 0, 'content.rls.floor_lab_denied');
select tests.reset_actor();

select * from finish();
rollback;
