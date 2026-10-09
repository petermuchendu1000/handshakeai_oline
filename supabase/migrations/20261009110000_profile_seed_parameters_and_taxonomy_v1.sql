-- module: profile
-- class: expand
-- forward-fix: values change only through new config_parameter_versions rows (SetConfigParameter, 26 §4.8) and the taxonomy
-- through a new version (PublishTaxonomyVersion, 11 §3.7); this migration is never edited.
--
-- 11 Practitioner Profile, module build (M4): the operational parameters 11 reads (00 §12.3; 11 §2.2, §3, §4, §7) and the
-- first published expertise taxonomy (D-46 default adopted by 35 R-166; 11 §2.2 "taxonomy_versions, fields,
-- credential_types"). Values marked "decided in build" are not stated by any document; they are the conservative choice
-- recorded in the module build report and change only by a new parameter version (D-46 and D-42 own them).
--
-- Commitment parameters 11 reads (`C15.idv_vendor_retention_days`, `C16.document_review_business_days`) belong to 25's
-- `ops.commitment_parameters` and are NOT seeded here: identity verification fails closed until 25 publishes the
-- contracted value (11 open question 9, D-43).

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('profile.cv_max_bytes', 'int', 'bytes', '20971520'::jsonb,
       'Largest CV upload accepted, in bytes (E-02 "PDF or DOCX, up to 20 MB"; 11 §2.2).'),
      ('profile.cv_low_confidence_bps', 'bps', 'bps', '7000'::jsonb,
       'Parsed CV entries below this confidence show "Check this" (E-02; 11 §2.2). Decided in build.'),
      ('profile.cv_parse_timeout_seconds', 'seconds', 'seconds', '120'::jsonb,
       'A CV still parsing after this long becomes parse_failed(timeout) (11 §3.2). Decided in build.'),
      ('profile.cv_parse_max_retries', 'int', null, '2'::jsonb,
       'Parse retries allowed per CV, the automatic one included (11 §4.2 item 5, §7). Decided in build.'),
      ('profile.cv_superseded_retention_days', 'int', 'days', '30'::jsonb,
       'Superseded CV files are deleted after this many days (11 §2.2, D-08). Decided in build; D-08 owns the value.'),
      ('profile.credential_recheck_days', 'int', 'days', '90'::jsonb,
       'Verified licences are re-checked at their registry this many days after verification (11 open question 7, D-42 default).'),
      ('profile.credential_verify_business_days', 'int', 'business_days', '3'::jsonb,
       'Target for SLA-CRED-VERIFY (E-03 "within 3 business days" for document review; Ops §0.4). Decided in build.'),
      ('profile.recheck_daily_cap', 'int', null, '200'::jsonb,
       'Scheduled credential re-checks started per registry per day (11 §7). Decided in build.'),
      ('profile.registry_retry_schedule', 'json', 'seconds', '[900, 3600, 14400, 86400]'::jsonb,
       'Delays before retrying a registry lookup that found the registry unavailable: 15 min, 1 h, 4 h, then daily (11 §4.3 item 4).'),
      ('profile.registry_health_slow_ms', 'int', 'milliseconds', '5000'::jsonb,
       'A registry health probe slower than this marks the registry degraded (11 §3.8). Decided in build.'),
      ('profile.idv_max_attempts', 'int', null, '3'::jsonb,
       'Provider identity attempts before a person reviews them; never a lockout (E-06 "Attempt 2 of 3"; C4).'),
      ('profile.idv_session_ttl_minutes', 'int', 'minutes', '60'::jsonb,
       'An identity session with no capture after this long is abandoned and does not count as an attempt (11 §3.4). Decided in build.'),
      ('profile.idv_poll_after_minutes', 'int', 'minutes', '15'::jsonb,
       'Identity sessions without a webhook for this long are polled from the vendor (11 §4.5 item 4). Decided in build.'),
      ('profile.idv_manual_review_business_days', 'int', 'business_days', '2'::jsonb,
       'A person reviews identity attempts within this many business days (E-06; SLA-IDV-REVIEW, 35 R-136).'),
      ('profile.pseudonym_code_length', 'int', null, '4'::jsonb,
       'Characters after the prefix of a new pseudonym code (P-XXXX, RF-XXXX; 11 §2.2).'),
      ('profile.max_pause_days', 'int', 'days', '90'::jsonb,
       'Longest "pause new offers" a practitioner can set at once (11 §5.1 PauseLookingForWork). Decided in build.'),
      ('profile.reserved_handles', 'json', null,
       '["admin","api","app","auth","help","labs","ledger","ops","pantheons","pantheonsai","record","r","security","settings","support","verify","www"]'::jsonb,
       'Handles nobody can claim (11 §5.1 ClaimHandle). Decided in build: platform route and brand words.')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'profile', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 11 and the module build report',
            '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;

-- ---------------------------------------------------------------------------------------------------------
-- Taxonomy version 1 (D-46 default, 35 R-166): the three MVP fields named in E-03 open question 1 (medicine, law,
-- software) with the sub-fields the blueprint names as examples (E-03, 11 §2.2 "Medicine › Cardiology ›
-- Interventional"), and the credential types 11 §2.2 lists as examples. Supply ops extends it through
-- DraftTaxonomyVersion / PublishTaxonomyVersion.
-- ---------------------------------------------------------------------------------------------------------
insert into profile.taxonomy_versions (id, version_no, status, change_summary, published_at, published_by)
values ('0192f2b0-0000-7000-8000-000000000001', 1, 'published',
        'Initial taxonomy: MVP fields of E-03 (medicine, law, software) and the credential types named in 11 §2.2.',
        pg_catalog.now(), '00000000-0000-0000-0000-000000000000')
on conflict (version_no) do nothing;

insert into profile.fields (id, parent_id, slug, label, synonyms, depth, introduced_in_version) values
  ('0192f2b0-0000-7000-8000-000000000101', null, 'medicine', 'Medicine', '{clinical medicine,physician,doctor}', 0, 1),
  ('0192f2b0-0000-7000-8000-000000000102', null, 'law', 'Law', '{legal,attorney,solicitor,barrister}', 0, 1),
  ('0192f2b0-0000-7000-8000-000000000103', null, 'software-engineering', 'Software engineering', '{software,programming,computer science}', 0, 1)
on conflict (slug) do nothing;
insert into profile.fields (id, parent_id, slug, label, synonyms, depth, introduced_in_version) values
  ('0192f2b0-0000-7000-8000-000000000111', '0192f2b0-0000-7000-8000-000000000101', 'internal-medicine', 'Internal medicine', '{general medicine,internist}', 1, 1),
  ('0192f2b0-0000-7000-8000-000000000112', '0192f2b0-0000-7000-8000-000000000101', 'cardiology', 'Cardiology', '{cardiologist,heart}', 1, 1),
  ('0192f2b0-0000-7000-8000-000000000113', '0192f2b0-0000-7000-8000-000000000101', 'oncology', 'Oncology', '{oncologist,cancer}', 1, 1)
on conflict (slug) do nothing;
insert into profile.fields (id, parent_id, slug, label, synonyms, depth, introduced_in_version) values
  ('0192f2b0-0000-7000-8000-000000000121', '0192f2b0-0000-7000-8000-000000000112', 'interventional-cardiology', 'Interventional cardiology', '{interventional}', 2, 1)
on conflict (slug) do nothing;

insert into profile.credential_types (id, code, label, category, has_expiry, requires_number, default_field_ids, counts_for_cred_ver, introduced_in_version) values
  ('0192f2b0-0000-7000-8000-000000000201', 'medical_licence', 'Medical licence', 'licence', true, true, '{0192f2b0-0000-7000-8000-000000000101}', true, 1),
  ('0192f2b0-0000-7000-8000-000000000202', 'board_certification', 'Board certification', 'board_certification', true, false, '{0192f2b0-0000-7000-8000-000000000101}', true, 1),
  ('0192f2b0-0000-7000-8000-000000000203', 'bar_admission', 'Bar admission', 'bar_admission', false, true, '{0192f2b0-0000-7000-8000-000000000102}', true, 1),
  ('0192f2b0-0000-7000-8000-000000000204', 'degree_phd', 'Doctoral degree (PhD)', 'degree', false, false, '{}', true, 1),
  ('0192f2b0-0000-7000-8000-000000000205', 'employment_senior_engineer', 'Employment as a senior engineer', 'employment', false, false, '{0192f2b0-0000-7000-8000-000000000103}', false, 1)
on conflict (code) do nothing;

select platform.apply_schema_ownership('profile');
