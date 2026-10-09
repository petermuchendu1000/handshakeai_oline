-- vetting.qualifications, qualification_versions, score_band_schemes, qualification_engagements (12 §2.2, §3.5, §6.2):
--   vetting.qualification_version_immutable and vetting.c1_qualification_requires_rate_card (VET-5), threshold band in
--   a published scheme, two people for publication, public reads of published rows only, staff configure reads,
--   public usage counts without tenant data, cross-tenant denial of the tenant-linked rows.
begin;
\ir _fixtures.psql
select plan(28);

select gen_random_uuid() as field \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.make_staff(array['vetting_reviewer']) as rev \gset
select tests.vetting_qualification_draft(:'field') as qav \gset
select qualification_id as qal, band_scheme_id as sbs from vetting.qualification_versions where id = :'qav' \gset

-- C1: a version cannot exist without a rate card.
select throws_like(format($$ update vetting.qualification_versions set rate_card_id = null where id = %L $$, :'qav'),
                   '%rate_card_id%', 'vetting.c1_qualification_requires_rate_card');
select throws_like(format($$ update vetting.qualification_versions set threshold_band_code = 'excellent' where id = %L $$, :'qav'),
                   '%VETTING.CRITERIA_INVALID%', 'vetting.qualification_versions_threshold_in_scheme');
select throws_like(format($$ update vetting.qualification_versions set status = 'published', published_at = now(), published_by = %L, approved_by = %L,
                                   decision_record_id = gen_random_uuid() where id = %L $$, :'qa', :'qa', :'qav'),
                   '%ck_qualification_versions__two_person%', 'vetting.qualification_versions_publish_two_people');
select throws_like(format($$ update vetting.qualification_versions set criteria = '[{"key": "only_one"}]', status = 'published', published_at = now(),
                                   published_by = gen_random_uuid(), approved_by = gen_random_uuid(), decision_record_id = gen_random_uuid() where id = %L $$, :'qav'),
                   '%ck_qualification_versions__criteria%', 'vetting.qualification_versions_two_to_six_criteria');
select tests.vetting_publish(:'qav');

-- VET-5: immutable once published; published -> superseded only; never deleted.
select throws_like(format($$ update vetting.qualification_versions set estimate_max_seconds = 7200 where id = %L $$, :'qav'),
                   '%VETTING.QUALIFICATION_VERSION_IMMUTABLE%', 'vetting.qualification_version_immutable');
select throws_like(format($$ update vetting.qualification_versions set status = 'draft' where id = %L $$, :'qav'),
                   '%VETTING.QUALIFICATION_VERSION_TRANSITION_INVALID%', 'vetting.qualification_version_immutable (no return to draft)');
select throws_like(format($$ delete from vetting.qualification_versions where id = %L $$, :'qav'),
                   '%VETTING.QUALIFICATION_VERSION_IMMUTABLE%', 'vetting.qualification_version_immutable (never deleted)');
select throws_like(format($$ insert into vetting.qualification_versions (qualification_id, version_no, status, format, description, brief_count, rate_card_id,
                               estimate_min_seconds, estimate_max_seconds, band_scheme_id, threshold_band_code, criteria, aggregation_method, max_attempts,
                               cooloff_days, resume_window_days, ai_tools_policy) values (%L, 2, 'published', 'conversation', 'x', 1, gen_random_uuid(),
                               60, 120, %L, 'meets', '[]', 'weighted_mean_band', 1, 0, 7, 'not_allowed') $$, :'qal', :'sbs'),
                   '%VETTING.QUALIFICATION_VERSION_TRANSITION_INVALID%', 'vetting.qualification_versions_start_as_drafts');
-- A draft against an unpublished scheme cannot be published.
insert into vetting.score_band_schemes (code, version_no, bands) values ('canary_draft_scheme', 1,
  '[{"code": "low", "label": "Low", "rank": 1}, {"code": "high", "label": "High", "rank": 2}]') returning id as sbs_draft \gset
insert into vetting.qualification_versions (qualification_id, version_no, format, description, brief_count, rate_card_id, estimate_min_seconds,
  estimate_max_seconds, band_scheme_id, threshold_band_code, criteria, aggregation_method, max_attempts, cooloff_days, resume_window_days, ai_tools_policy)
values (:'qal', 2, 'conversation', 'Screening conversation.', 1, gen_random_uuid(), 900, 1800, :'sbs_draft', 'high',
        '[{"key": "a"}, {"key": "b"}]', 'weighted_mean_band', 2, 0, 7, 'not_allowed') returning id as qav2 \gset
select throws_like(format($$ update vetting.qualification_versions set status = 'published', published_at = now(), published_by = gen_random_uuid(),
                                   approved_by = gen_random_uuid(), decision_record_id = gen_random_uuid() where id = %L $$, :'qav2'),
                   '%VETTING.BAND_SCHEME_NOT_PUBLISHED%', 'vetting.qualification_versions_band_scheme_published');

-- Score-band schemes: valid bands, immutable from published.
select throws_like($$ insert into vetting.score_band_schemes (code, version_no, bands) values ('canary_bad', 1,
                      '[{"code": "a", "label": "A", "rank": 1}, {"code": "a", "label": "B", "rank": 2}]') $$,
                   '%VETTING.BAND_SCHEME_INVALID%', 'vetting.score_band_schemes_codes_unique');
select throws_like(format($$ update vetting.score_band_schemes set bands = bands || '[{"code": "x", "label": "X", "rank": 9}]' where id = %L $$, :'sbs'),
                   '%VETTING.BAND_SCHEME_IMMUTABLE%', 'vetting.score_band_schemes_immutable_after_publish');
select is((select status from vetting.score_band_schemes where code = 'four_band_standard' and version_no = 1), 'draft',
          'vetting.score_band_schemes_reference_seed_is_a_draft');

-- Reads.
select tests.act_as_anon();
select is((select count(*)::int from vetting.qualification_versions where qualification_id = :'qal'), 1, 'vetting.rls.qualification_versions_public_reads_published_only');
select ok((select count(*) from vetting.score_band_schemes where status = 'draft') = 0, 'vetting.rls.score_band_schemes_public_hides_drafts');
select is((select count(*)::int from vetting.qualifications where id = :'qal'), 1, 'vetting.rls.qualifications_public_reads');
select tests.act_as_staff(:'qa');
select is((select count(*)::int from vetting.qualification_versions where qualification_id = :'qal'), 2, 'vetting.rls.qualification_versions_staff_configure_reads_drafts');
select tests.reset_actor();

-- Engagement links: staff qualifications:configure in the tenant scope; public counts only.
insert into vetting.qualification_engagements (qualification_id, lab_org_id, engagement_id, accepted_band_code)
values (:'qal', :'lab_a', gen_random_uuid(), 'meets');
select tests.act_as_anon();
select is(vetting.qualification_usage_counts(:'qal'), 1, 'vetting.qualification_usage_counts_public_count');
select throws_like($$ select count(*) from vetting.qualification_engagements $$, '%permission denied%', 'vetting.rls.qualification_engagements_anon_denied');
select tests.act_as_staff(:'rev');
select is(tests.visible_count('vetting.qualification_engagements'), 0, 'vetting.rls.qualification_engagements_staff_without_configure_denied');
select tests.act_as_staff(:'qa');
select is(tests.visible_count('vetting.qualification_engagements'), 1, 'vetting.rls.qualification_engagements_staff_reads');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('vetting.qualification_engagements', :'lab_a', :'lab_b');
-- Client-provided item sets carry the tenant (Q-3); a draft one is visible to no lab.
select tests.vetting_qualification_draft(:'field', :'lab_a');
select tests.assert_cross_tenant_denied('vetting.qualification_versions', :'lab_a', :'lab_b');

select * from finish();
rollback;
