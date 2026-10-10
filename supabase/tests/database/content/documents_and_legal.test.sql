-- content.documents, document_versions, redirects, legal_documents, legal_document_versions and legal_acceptances
-- (23 §2.2, §3.1–§3.3, §6.2, §10.1 CNT-3, CNT-5, CNT-12; C19, C22; 35 R-030, R-127, R-129, R-161).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['comms_editor']) as stf_comms \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.practitioner_user(:'prc_1') as prc1_user \gset
select tests.practitioner_user(:'prc_2') as prc2_user \gset
-- 23's staff read is `content_records:read` (20261009000000), seeded for comms_editor; qa_lead holds only the tenant-content
-- code `content:read`, which opens no content.* row.

-- R-127: one consent store; the 23 cookie table no longer exists.
select hasnt_table('content', 'cookie_consents', 'content.cookie_categories_minimal: content.cookie_consents is dropped (35 R-127, one store in 26)');

-- ---------------------------------------------------------------------------------------------------------
-- Documents and versions
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('content');
insert into content.documents (id, type, page_id, route, slug, audience, source_path, owner_staff_id, review_by_on, status, first_published_at, help_category)
values ('0192f2a0-0000-7000-8000-00000000c101', 'story', 'M-15', '/stories/canary-story', 'canary-story', 'practitioner', 'content/story/canary-story.mdx',
        gen_random_uuid(), current_date + 180, 'published', now(), null),
       ('0192f2a0-0000-7000-8000-00000000c102', 'research_article', null, '/research/outcomes-study', 'outcomes-study', 'everyone',
        'content/research_article/outcomes-study.mdx', gen_random_uuid(), current_date + 180, 'published', now(), null),
       ('0192f2a0-0000-7000-8000-00000000c103', 'help_article', null, '/help/practitioners/pay-schedule', 'pay-schedule', 'practitioner',
        'content/help_article/pay-schedule.mdx', gen_random_uuid(), current_date + 90, 'scheduled', null, 'pay_tax');
update content.documents set is_outcomes_study = true where id = '0192f2a0-0000-7000-8000-00000000c102';
select throws_like($$ insert into content.documents (type, route, audience, source_path, owner_staff_id, review_by_on)
                      values ('faq_entry', '/help/practitioners#x', 'practitioner', 'content/faq_entry/x.mdx', gen_random_uuid(), current_date) $$,
                   '%ck_documents__help_required%', 'content.documents.help_category_required_for_help (35 R-161)');
select throws_like($$ insert into content.documents (type, route, audience, source_path, owner_staff_id, review_by_on, help_category)
                      values ('help_article', '/help/labs/x', 'practitioner', 'content/help_article/x.mdx', gen_random_uuid(), current_date, 'lab_billing') $$,
                   '%ck_documents__help_category%', 'content.documents.lab_help_categories_only_for_lab_audience (35 R-161)');
select throws_like($$ update content.documents set slug = 'canary-story-renamed' where id = '0192f2a0-0000-7000-8000-00000000c101' $$,
                   'CONTENT.SLUG_IMMUTABLE%', 'content.slug_change_requires_redirect: a published slug never changes');
select throws_like($$ update content.documents set route = '/stories/moved' where id = '0192f2a0-0000-7000-8000-00000000c101' $$,
                   'CONTENT.SLUG_IMMUTABLE%', 'content.slug_change_requires_redirect: a published route never changes');
select throws_like($$ update content.documents set status = 'retired', retired_at = now(), retire_mode = 'gone', retire_reason = 'outdated'
                      where id = '0192f2a0-0000-7000-8000-00000000c102' $$,
                   'CONTENT.OUTCOMES_STUDY_NOT_RETIRABLE%', 'content.outcomes_study_not_hideable: the outcomes study cannot be retired (C22)');
select throws_like($$ update content.documents set is_indexable = false where id = '0192f2a0-0000-7000-8000-00000000c102' $$,
                   'CONTENT.OUTCOMES_STUDY_NOT_RETIRABLE%', 'content.outcomes_study_not_hideable: the outcomes study cannot be hidden from search');
select throws_like($$ update content.documents set status = 'retired', retired_at = now(), retire_mode = 'redirect', retire_reason = 'replaced'
                      where id = '0192f2a0-0000-7000-8000-00000000c101' $$,
                   '%ck_documents__successor%', 'content.slug_change_requires_redirect: a redirect retirement names a successor');

insert into content.document_versions (id, document_id, version_no, git_commit_sha, source_sha256, compiled_sha256, release, title, summary, frontmatter,
  frontmatter_schema_version, body_text, ledger_metric_keys, figure_definition_refs, lint_result, lint_rule_version, approved_by_staff_id, published_at)
values ('0192f2a0-0000-7000-8000-00000000c201', '0192f2a0-0000-7000-8000-00000000c101', 1, repeat('a', 40), repeat('a', 64), repeat('b', 64), 'rel-1',
        'A practitioner story', 'Summary', '{}', 1, 'Body text about cardiology practice', '{LG-ACTIVE}',
        '[{"kind":"ledger_metric_version","ref":"mdv_x"}]', '{"CNT-RAW-NUMBER":"pass"}', 1, gen_random_uuid(), now());
select throws_like($$ insert into content.document_versions (document_id, version_no, git_commit_sha, source_sha256, compiled_sha256, release, title, frontmatter,
                        frontmatter_schema_version, body_text, figure_definition_refs, lint_result, lint_rule_version, approved_by_staff_id, published_at)
                      values ('0192f2a0-0000-7000-8000-00000000c101', 2, repeat('a', 40), repeat('a', 64), repeat('b', 64), 'rel-2', 'T', '{}', 1, 'b',
                        '[{"kind":"hand_typed","ref":"42%"}]', '{}', 1, gen_random_uuid(), now()) $$,
                   '%ck_document_versions__figure_definition_refs%', 'content.embedded_metrics_resolve: every figure carries a known definition_ref kind (35 R-030)');
select throws_like($$ insert into content.document_versions (document_id, version_no, git_commit_sha, source_sha256, compiled_sha256, release, title, frontmatter,
                        frontmatter_schema_version, body_text, ledger_metric_keys, lint_result, lint_rule_version, approved_by_staff_id, published_at)
                      values ('0192f2a0-0000-7000-8000-00000000c101', 2, repeat('a', 40), repeat('a', 64), repeat('b', 64), 'rel-2', 'T', '{}', 1, 'b',
                        '{"42 percent"}', '{}', 1, gen_random_uuid(), now()) $$,
                   '%ck_document_versions__ledger_metric_keys%', 'content.embedded_metrics_resolve: embedded metric keys are LG-* keys');
select throws_like($$ update content.document_versions set title = 'Rewritten' where id = '0192f2a0-0000-7000-8000-00000000c201' $$,
                   'CONTENT.VERSION_IMMUTABLE%', 'content.document_versions.immutable_except_status');
update content.documents set current_version_id = '0192f2a0-0000-7000-8000-00000000c201' where id = '0192f2a0-0000-7000-8000-00000000c101';
select is((select count(*)::int from content.document_versions where search_tsv @@ to_tsquery('english', 'cardiology')), 1,
          'content.document_versions.search_tsv_generated (help search, 02 row 28)');

-- Redirects: no chains or loops (CNT-5).
insert into content.redirects (from_path, to_path, status_code, reason) values ('/stories/old-story', '/stories/canary-story', 301, 'slug_change');
select throws_like($$ insert into content.redirects (from_path, to_path, status_code, reason) values ('/stories/older', '/stories/old-story', 301, 'slug_change') $$,
                   'CONTENT.REDIRECT_LOOP%', 'content.slug_change_requires_redirect: a redirect never points at another redirect');
select throws_like($$ insert into content.redirects (from_path, status_code, reason) values ('/x', 301, 'legacy') $$,
                   '%ck_redirects__to_path%', 'content.redirects.301_needs_target');
select tests.reset_actor();

select tests.act_as_anon();
select is(tests.visible_count('content.documents'), 2, 'content.rls.documents_public_reads_published');
select is(tests.visible_count('content.document_versions'), 1, 'content.rls.document_versions_public_reads_published');
select is(tests.visible_count('content.redirects'), 1, 'content.rls.redirects_public_reads_active');
select throws_ok($$ insert into content.redirects (from_path, to_path, status_code, reason) values ('/a', '/b', 301, 'legacy') $$, '42501', null,
                 'content.rls.redirects_anon_cannot_write');
select tests.act_as_staff(:'stf_comms');
select is(tests.visible_count('content.documents'), 3, 'content.rls.documents_staff_reads_scheduled');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('content.documents'), 2, 'content.rls.documents_staff_without_grant_reads_public_only');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Legal hub (CNT-3, C19)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('content');
-- The legal hub is reference data seeded by migration (20261010230300), so these two documents already exist:
-- the fixture adopts the real rows under the ids the assertions below use rather than inserting duplicates.
update content.legal_documents set id = '0192f2a0-0000-7000-8000-00000000c301', owner_staff_id = gen_random_uuid()
 where key = 'practitioner_agreement';
update content.legal_documents set id = '0192f2a0-0000-7000-8000-00000000c302', owner_staff_id = gen_random_uuid()
 where key = 'cookies';
insert into content.legal_document_versions (id, legal_document_id, version_no, version_label, effective_on, published_at, is_material, plain_summary,
  change_summary, source_sha256, git_commit_sha, approved_by_staff_id, status)
values ('0192f2a0-0000-7000-8000-00000000c401', '0192f2a0-0000-7000-8000-00000000c301', 1, 'v1.0', current_date, now(), true, '["You are paid for all required time."]',
        'First version', repeat('c', 64), repeat('c', 40), gen_random_uuid(), 'in_force');
select throws_like($$ update content.legal_document_versions set change_summary = 'Quietly reworded' where id = '0192f2a0-0000-7000-8000-00000000c401' $$,
                   'CONTENT.LEGAL_VERSION_IMMUTABLE%', 'content.legal_versions_immutable: a legal version''s text never changes');
select throws_like($$ update content.legal_document_versions set effective_on = current_date - 30 where id = '0192f2a0-0000-7000-8000-00000000c401' $$,
                   'CONTENT.LEGAL_VERSION_IMMUTABLE%', 'content.legal_versions_immutable: an effective date is never back-dated');
select throws_like($$ delete from content.legal_document_versions where id = '0192f2a0-0000-7000-8000-00000000c401' $$,
                   '%', 'content.legal_versions_immutable: every version stays linkable (no delete)');
select throws_like($$ update content.legal_document_versions set status = 'scheduled' where id = '0192f2a0-0000-7000-8000-00000000c401' $$,
                   'CONTENT.LEGAL_VERSION_IMMUTABLE%', 'content.legal_versions_immutable: an in-force version only moves to superseded');
select throws_like($$ insert into content.legal_document_versions (legal_document_id, version_no, version_label, effective_on, published_at, is_material,
                        plain_summary, change_summary, source_sha256, git_commit_sha, approved_by_staff_id, status)
                      values ('0192f2a0-0000-7000-8000-00000000c301', 2, 'v2.0', current_date + 30, now(), true, '["Changed."]', 'Material change',
                        repeat('d', 64), repeat('d', 40), gen_random_uuid(), 'scheduled') $$,
                   'CONTENT.DECISION_RECORD_REQUIRED%', 'content.material_change_needs_notice: a material change to the practitioner agreement carries a DR (TERMS-CHANGE)');
select throws_like($$ insert into content.legal_document_versions (legal_document_id, version_no, version_label, effective_on, published_at, is_material,
                        plain_summary, change_summary, source_sha256, git_commit_sha, approved_by_staff_id, status)
                      values ('0192f2a0-0000-7000-8000-00000000c301', 2, 'v1.1', current_date, now(), false, '["Typo."]', 'Typo',
                        repeat('d', 64), repeat('d', 40), gen_random_uuid(), 'in_force') $$,
                   '%ck_legal_document_versions__non_material_reason%', 'content.material_change_needs_notice: a non-material change states why');
insert into content.legal_document_versions (id, legal_document_id, version_no, version_label, effective_on, published_at, is_material, plain_summary,
  change_summary, source_sha256, git_commit_sha, approved_by_staff_id, decision_record_id, status)
values ('0192f2a0-0000-7000-8000-00000000c402', '0192f2a0-0000-7000-8000-00000000c301', 2, 'v2.0', current_date + 30, now(), true, '["Clearer notice."]',
        'Notice wording', repeat('d', 64), repeat('d', 40), gen_random_uuid(), gen_random_uuid(), 'scheduled');
select throws_like($$ insert into content.legal_document_versions (legal_document_id, version_no, version_label, effective_on, published_at, is_material,
                        plain_summary, change_summary, source_sha256, git_commit_sha, approved_by_staff_id, decision_record_id, status)
                      values ('0192f2a0-0000-7000-8000-00000000c301', 3, 'v3.0', current_date + 40, now(), true, '["x"]', 'x',
                        repeat('e', 64), repeat('e', 40), gen_random_uuid(), gen_random_uuid(), 'scheduled') $$,
                   '%uq_legal_document_versions__one_scheduled%', 'content.legal_document_versions.one_pending_version (23 §10.2)');
update content.legal_document_versions set pdf_file_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-00000000c402';
select throws_like($$ update content.legal_document_versions set pdf_file_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-00000000c402' $$,
                   'CONTENT.LEGAL_VERSION_IMMUTABLE%', 'content.legal_versions_immutable: a rendered PDF is attached once');
update content.legal_document_versions set status = 'superseded', superseded_at = now() where id = '0192f2a0-0000-7000-8000-00000000c401';
update content.legal_document_versions set status = 'in_force' where id = '0192f2a0-0000-7000-8000-00000000c402';
select is((select count(*)::int from content.legal_document_versions where legal_document_id = '0192f2a0-0000-7000-8000-00000000c301'), 2,
          'content.signed_version_shown: every version stays on file beside the version in force (C3)');

-- Acceptances (append-only; contract_records).
insert into content.legal_acceptances (user_id, legal_document_version_id, context, page_id, text_sha256)
values (:'prc1_user', '0192f2a0-0000-7000-8000-00000000c402', 'sign_up', 'S-01', repeat('f', 64)),
       (:'prc2_user', '0192f2a0-0000-7000-8000-00000000c402', 'sign_up', 'S-01', repeat('f', 64));
select throws_like(format($$ insert into content.legal_acceptances (user_id, legal_document_version_id, context, page_id, text_sha256)
                             values (%L, '0192f2a0-0000-7000-8000-00000000c402', 'sign_up', 'S-01', repeat('f', 64)) $$, :'prc1_user'),
                   '%uq_legal_acceptances__user_version_context%', 'content.legal_acceptances.one_per_user_version_context');
select tests.reset_actor();
select * from tests.assert_append_only('content.legal_acceptances');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('content.legal_acceptances'), 1, 'content.rls.legal_acceptances_owner_reads_own');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('content.legal_acceptances'), 0, 'content.rls.legal_acceptances_lab_denied');
select tests.act_as_staff(:'stf_comms');
select is(tests.visible_count('content.legal_acceptances'), 2, 'content.rls.legal_acceptances_staff_with_grant_reads');
select tests.act_as_staff(:'stf_qa');
select is(tests.visible_count('content.legal_acceptances'), 0, 'content.rls.legal_acceptances_staff_without_grant_denied');
select tests.act_as_anon();
-- The legal hub is seeded reference data (20261010230300), so the count is the whole registry, not this file's
-- two fixtures: what matters is that an anonymous reader sees every legal document (23 §6.2, hub nav is public).
select is(tests.visible_count('content.legal_documents'),
          (select count(*)::int from content.legal_documents),
          'content.rls.legal_documents_public_reads');
select cmp_ok(tests.visible_count('content.legal_documents'), '>=', 13,
              'content.rls.legal_documents_public_reads: the whole seeded hub is publicly readable');
select is(tests.visible_count('content.legal_document_versions'), 2, 'content.rls.legal_document_versions_public_reads_every_version');
select throws_ok($$ select * from content.legal_acceptances $$, '42501', null, 'content.rls.legal_acceptances_anon_denied');
select tests.act_as_system();
select is(tests.visible_count('content.legal_acceptances'), 2, 'content.rls.legal_acceptances_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
