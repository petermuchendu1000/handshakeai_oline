-- labs.sows and labs.sow_versions (13 §2.2, §3.6, §3.7): L11 immutability from `sent`, L12
-- labs.c2_sow_requires_wind_down_estimate, drafts staff-only, one open version, cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(20);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_project(:'lab_a') as prj \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.labs_sow_draft(:'lab_a', :'prj') as v1 \gset
select sow_id as sow from labs.sow_versions where id = :'v1' \gset

-- C2 (L12): no send without a wind-down estimate and hash.
select throws_like(format($$ update labs.sow_versions set status = 'sent', content_sha256 = repeat('a', 64), sent_at = now() where id = %L $$, :'v1'),
                   '%ck_sow_versions__sent%', 'labs.c2_sow_requires_wind_down_estimate');
select throws_like(format($$ insert into labs.sow_versions (lab_org_id, sow_id, version_no, status, body, currency, price_model, billing_cadence,
                               payment_terms_days, security_tier, content_retention_days, breach_notice_hours, practitioner_notice_days,
                               monitoring_policy, lab_ending_notice_days) values (%L, %L, 2, 'sent', '{}', 'USD', 'per_item', 'monthly', 30,
                               'standard', 30, 72, 7, 'output_only', 7) $$, :'lab_a', :'sow'),
                   '%', 'labs.sow_versions_start_as_drafts');
select lives_ok(format($$ update labs.sow_versions set body = '{"clauses": [1]}' where id = %L $$, :'v1'), 'labs.sow_versions_draft_is_editable');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select is(tests.visible_count('labs.sow_versions'), 0, 'labs.rls.sow_versions_tenant_does_not_see_drafts');
select is(tests.visible_count('labs.sows'), 1, 'labs.rls.sows_tenant_reads');
select tests.reset_actor();
select tests.labs_sow_send(:'v1') as hash \gset
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select is(tests.visible_count('labs.sow_versions'), 1, 'labs.rls.sow_versions_tenant_reads_sent');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is(tests.visible_count('labs.sow_versions'), 0, 'labs.rls.sow_versions_tenant_without_sow_read_denied');
select tests.act_as_staff(:'dl');
select is(tests.visible_count('labs.sow_versions'), 1, 'labs.rls.sow_versions_staff_reads');
select tests.reset_actor();

-- L11: immutable from sent; only status, the one-time PDF facts and signature or withdrawal facts move.
select throws_like(format($$ update labs.sow_versions set practitioner_notice_days = 3 where id = %L $$, :'v1'),
                   '%LABS.SOW_IMMUTABLE%', 'labs.sow_versions_immutable_after_send');
select lives_ok(format($$ update labs.sow_versions set pdf_file_id = %L, pdf_sha256 = repeat('b', 64) where id = %L $$,
                       tests.make_file('tenant', :'lab_a'), :'v1'), 'labs.sow_versions_pdf_set_once');
select throws_like(format($$ update labs.sow_versions set pdf_sha256 = repeat('c', 64) where id = %L $$, :'v1'),
                   '%LABS.SOW_IMMUTABLE%', 'labs.sow_versions_pdf_not_reset');
select throws_like(format($$ update labs.sow_versions set status = 'draft' where id = %L $$, :'v1'),
                   '%LABS.SOW_TRANSITION_INVALID%', 'labs.sow_versions_no_return_to_draft');
select throws_like(format($$ delete from labs.sow_versions where id = %L $$, :'v1'), '%LABS.SOW_IMMUTABLE%', 'labs.sow_versions_never_deleted');
-- One open *draft* per SOW (13 §3.7, migration 20261009130000): a new draft may coexist with a sent version (the
-- negotiation loop drafts v2 from the sent v1), but two drafts are rejected.
select lives_ok(format($$ insert into labs.sow_versions (lab_org_id, sow_id, version_no, body, currency, price_model, billing_cadence,
                               payment_terms_days, security_tier, content_retention_days, breach_notice_hours, practitioner_notice_days,
                               monitoring_policy, lab_ending_notice_days) values (%L, %L, 2, '{}', 'USD', 'per_item', 'monthly', 30,
                               'standard', 30, 72, 7, 'output_only', 7) $$, :'lab_a', :'sow'),
                'labs.sow_versions_draft_alongside_sent');
select throws_like(format($$ insert into labs.sow_versions (lab_org_id, sow_id, version_no, body, currency, price_model, billing_cadence,
                               payment_terms_days, security_tier, content_retention_days, breach_notice_hours, practitioner_notice_days,
                               monitoring_policy, lab_ending_notice_days) values (%L, %L, 3, '{}', 'USD', 'per_item', 'monthly', 30,
                               'standard', 30, 72, 7, 'output_only', 7) $$, :'lab_a', :'sow'),
                   '%uq_sow_versions__one_draft%', 'labs.sow_versions_one_open_draft');
select throws_like(format($$ update labs.sows set project_id = gen_random_uuid() where id = %L $$, :'sow'),
                   '%LABS.SOW_IMMUTABLE%', 'labs.sows_lineage_frozen_except_status');
select tests.assert_cross_tenant_denied('labs.sows', :'lab_a', :'lab_b');

select * from finish();
rollback;
