-- 11 module build seed (20261009110000): operational parameters resolve through platform.get_parameter for every role that
-- runs profile commands, and taxonomy version 1 is published with the documented MVP fields and credential types (D-46,
-- D-42: employment never counts toward LG-CRED-VER).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select is((select count(*)::int from platform.config_parameters where owner_module = 'profile'
            and key in ('profile.cv_max_bytes','profile.cv_low_confidence_bps','profile.cv_parse_timeout_seconds',
                        'profile.cv_parse_max_retries','profile.cv_superseded_retention_days','profile.credential_recheck_days',
                        'profile.credential_verify_business_days','profile.recheck_daily_cap','profile.registry_retry_schedule',
                        'profile.registry_health_slow_ms','profile.idv_max_attempts','profile.idv_session_ttl_minutes',
                        'profile.idv_poll_after_minutes','profile.idv_manual_review_business_days','profile.pseudonym_code_length',
                        'profile.max_pause_days','profile.reserved_handles')), 17,
          'profile.parameters_seeded: every N value 11 reads is a parameter (00 §12.3)');

select tests.act_as_writer('profile');
select is((select value from platform.get_parameter('profile.cv_max_bytes')), '20971520'::jsonb,
          'profile.parameters_seeded: writer_profile resolves profile.cv_max_bytes (20 MB, E-02)');
select is((select value from platform.get_parameter('profile.idv_max_attempts')), '3'::jsonb,
          'profile.parameters_seeded: three identity attempts before a person reviews them (E-06)');
select tests.act_as_system();
select is((select jsonb_array_length(value) from platform.get_parameter('profile.registry_retry_schedule')), 4,
          'profile.parameters_seeded: app_system resolves the registry retry schedule (11 §4.3)');
select tests.reset_actor();

select is((select status from profile.taxonomy_versions where version_no = 1), 'published',
          'profile.taxonomy_v1_published: version 1 is published');
select tests.act_as_anon();
select is((select count(*)::int from profile.fields where slug in ('medicine','law','software-engineering') and depth = 0), 3,
          'profile.taxonomy_v1_published: the three MVP fields are public');
select is((select f.slug from profile.fields f join profile.fields p on p.id = f.parent_id where f.slug = 'interventional-cardiology'), 'interventional-cardiology',
          'profile.taxonomy_v1_published: sub-fields hang under their parents');
select is((select counts_for_cred_ver from profile.credential_types where code = 'employment_senior_engineer'), false,
          'profile.c16_secondary_evidence_excluded_from_cred_ver: employment facts never count toward LG-CRED-VER (D-42)');
select tests.reset_actor();
select throws_like($$ update profile.taxonomy_versions set change_summary = 'edited' where version_no = 1 $$, '%',
                   'profile.taxonomy_v1_published: a published version is immutable');

select * from finish();
rollback;
