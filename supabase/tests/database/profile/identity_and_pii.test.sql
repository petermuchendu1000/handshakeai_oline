-- profile.practitioner_identities, profile.identity_verifications, identities_masked_v and reveal_identity (11 §2.2, §3.4,
-- §6.2, §10.1 PRF-3, PRF-4, PRF-10; C15, C4; 35 R-091): no biometric storage, legal-name lock, terminal freeze, masked staff
-- reads and audited reveals.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['verification_officer']) as stf_vo \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset

insert into profile.practitioner_identities (practitioner_id, preferred_name, legal_name, country_of_residence, date_of_birth_ciphertext)
values (:'prc_1', 'Canary Preferred', 'Canary Legal Name', 'GB', '\x0102'::bytea),
       (:'prc_2', 'Canary Two', null, null, null);

-- ---------------------------------------------------------------------------------------------------------
-- C15 (PRF-3, R-091): no identity-document image, selfie or liveness media anywhere in profile; sensitive data only as
-- envelope ciphertext; no identity-documents bucket.
-- ---------------------------------------------------------------------------------------------------------
select is_empty($$
  select c.relname || '.' || a.attname
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'profile' and c.relkind in ('r','p','v') and a.attnum > 0 and not a.attisdropped
     and a.attname ~* '(image|selfie|photo|portrait|liveness_(video|media)|video|biometric|face_(image|template|scan)|document_(scan|image)|id_document|selfie)'
$$, 'profile.c15_no_biometric_storage: no column can hold identity images, selfies or liveness media');
select is_empty($$
  select c.relname || '.' || a.attname
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'profile' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
     and col_description(c.oid, a.attnum) like 'pii:sensitive%'
     and c.relname || '.' || a.attname not in ('practitioner_identities.date_of_birth_ciphertext', 'credentials.number_ciphertext')
$$, 'profile.c15_no_biometric_storage: pii:sensitive columns are only the allow-listed envelope ciphertexts');
select is_empty($$
  select a.attname from pg_attribute a
   where a.attrelid = 'profile.identity_verifications'::regclass and a.attnum > 0 and not a.attisdropped
     and (a.attname like '%file%' or format_type(a.atttypid, a.atttypmod) = 'bytea')
$$, 'profile.c15_no_biometric_storage: identity verifications store results only (no file or binary column, R-091)');
select is((select count(*)::int from storage.buckets where id = 'identity-documents'), 0,
          'profile.c15_no_biometric_storage: no identity-documents bucket exists (R-093)');
select throws_like($$ insert into platform.files (bucket, object_path, path_scope, owner_module, owner_type, owner_id, classification,
                        declared_mime_type, max_size_bytes, status) values ('identity-documents', 'p/x/profile/idv/1.jpg', 'practitioner', 'profile',
                        'identity_verification', gen_random_uuid(), 'pii_sensitive', 'image/jpeg', 100, 'pending') $$,
                   '%ck_files__%', 'profile.c15_no_biometric_storage: platform.files refuses an identity-documents bucket');

-- ---------------------------------------------------------------------------------------------------------
-- PRF-10: the legal name is locked after identity verification.
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('profile');
update profile.practitioner_identities set legal_name = 'Canary Legal Name II' where practitioner_id = :'prc_1';
update profile.practitioner_identities set legal_name_locked_at = now() where practitioner_id = :'prc_1';
select throws_like(format($$ update profile.practitioner_identities set legal_name = 'Someone Else' where practitioner_id = %L $$, :'prc_1'),
                   'PROFILE.FIELD_LOCKED%', 'profile.legal_name_locked_after_idv: a locked legal name cannot be edited');
select throws_like(format($$ update profile.practitioner_identities set legal_name_locked_at = null where practitioner_id = %L $$, :'prc_1'),
                   'PROFILE.FIELD_LOCKED%', 'profile.legal_name_locked_after_idv: the lock itself cannot be cleared');
select set_config('profile.apply_name_change', 'on', true);
update profile.practitioner_identities set legal_name = 'Canary Legal Name III' where practitioner_id = :'prc_1';
select set_config('profile.apply_name_change', '', true);
select is((select legal_name from profile.practitioner_identities where practitioner_id = :'prc_1'), 'Canary Legal Name III',
          'profile.legal_name_locked_after_idv: ApplyLegalNameChange (session flag) updates the locked name');
select lives_ok(format($$ update profile.practitioner_identities set pending_legal_name = 'Canary New', pending_legal_name_reason = 'Marriage'
                          where practitioner_id = %L $$, :'prc_1'), 'profile.legal_name_locked_after_idv: RequestLegalNameChange stores a pending name');
select tests.reset_actor();

-- Owner edits only display fields by column grant; staff and labs have no table policy (11 §6.2).
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('profile.practitioner_identities'), 1, 'profile.rls.practitioner_identities_owner_reads_own');
update profile.practitioner_identities set preferred_name = 'Canary Edited' where practitioner_id = :'prc_1';
select is((select preferred_name from profile.practitioner_identities), 'Canary Edited', 'profile.rls.practitioner_identities_owner_updates_display_fields');
select throws_ok($$ update profile.practitioner_identities set legal_name = 'X' $$, '42501', null, 'profile.rls.practitioner_identities_owner_cannot_set_legal_name');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('profile.practitioner_identities', format('practitioner_id = %L', :'prc_1')), 0,
          'profile.rls.practitioner_identities_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('profile.practitioner_identities'), 0, 'profile.rls.practitioner_identities_lab_denied');
select is((select count(*)::int from profile.identities_masked_v), 0, 'profile.rls.identities_masked_v_lab_denied');
select tests.act_as_staff(:'stf_vo');
select is(tests.visible_count('profile.practitioner_identities'), 0, 'profile.rls.practitioner_identities_no_staff_policy');
select is((select initials from profile.identities_masked_v where practitioner_id = :'prc_1'), 'CLNI',
          'profile.rls.identities_masked_v_staff_reads_initials');
select is((select has_dob from profile.identities_masked_v where practitioner_id = :'prc_1'), true, 'profile.rls.identities_masked_v_staff_reads_has_dob');
select throws_like(format($$ select * from profile.reveal_identity(%L, 'curiosity') $$, :'prc_1'), 'PROFILE.PURPOSE_REQUIRED%',
                   'profile.rls.reveal_identity_requires_purpose');
select is((select legal_name from profile.reveal_identity(:'prc_1', 'verification')), 'Canary Legal Name III', 'profile.rls.reveal_identity_staff_with_grant');
select tests.reset_actor();
select is((select count(*)::int from platform.audit_log where action = 'reveal_pii' and subject_practitioner_id = :'prc_1' and purpose_code = 'verification'),
          1, 'profile.rls.reveal_identity_writes_audit (00 §14)');
select tests.act_as_staff(:'stf_support');
select ok((select count(*) from profile.identities_masked_v) >= 2, 'profile.rls.identities_masked_v_support_reads_masked');
select throws_like(format($$ select * from profile.reveal_identity(%L, 'verification') $$, :'prc_1'), 'PROFILE.FORBIDDEN%',
                   'profile.rls.reveal_identity_without_grant_denied');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from profile.identities_masked_v), 0, 'profile.rls.identities_masked_v_staff_without_grant_denied');
select tests.act_as_anon();
select throws_ok($$ select * from profile.practitioner_identities $$, '42501', null, 'profile.rls.practitioner_identities_anon_denied');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Identity verifications (11 §3.4; C4 PRF-4 at the database: no lockout state, a manual review opens after failures)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('profile');
insert into profile.identity_verifications (id, practitioner_id, method, attempt_no, status, provider, vendor_session_ref, started_at)
values ('0192f2a0-0000-7000-8000-00000000d001', :'prc_2', 'provider', 1, 'started', 'didit', 'sess-canary-1', now());
select throws_like(format($$ insert into profile.identity_verifications (practitioner_id, method, attempt_no, status, provider, vendor_session_ref)
                             values (%L, 'provider', 2, 'started', 'didit', 'sess-canary-2') $$, :'prc_2'),
                   '%uq_identity_verifications__one_open_session%', 'profile.identity_verifications.one_open_provider_session');
update profile.identity_verifications set status = 'failed', failure_code = 'face_mismatch', completed_at = now()
 where id = '0192f2a0-0000-7000-8000-00000000d001';
select throws_like($$ update profile.identity_verifications set failure_code = 'glare' where id = '0192f2a0-0000-7000-8000-00000000d001' $$,
                   'PROFILE.IDV_FROZEN%', 'profile.identity_verifications.terminal_rows_frozen');
select lives_ok($$ update profile.identity_verifications set vendor_data_deleted_at = now() where id = '0192f2a0-0000-7000-8000-00000000d001' $$,
                'profile.c15_vendor_deletion_on_schedule: the purge job stamps vendor deletion on a terminal row');
select is_empty($$ select a.attname from pg_attribute a where a.attrelid = 'profile.identity_verifications'::regclass and a.attnum > 0
                     and a.attname ~ '(locked|lockout|blocked|banned|suspended)' $$,
                'profile.c4_idv_failure_routes_to_person: no lockout state exists on identity verifications');
select lives_ok(format($$ insert into profile.identity_verifications (practitioner_id, method, reviews_id, attempt_no, status, manual_review_reason,
                          requested_check_code, sla_due_at) values (%L, 'manual_review', '0192f2a0-0000-7000-8000-00000000d001', 1, 'in_review',
                          'max_attempts', 'didit_document_only', now() + interval '2 days') $$, :'prc_2'),
                'profile.c4_idv_failure_routes_to_person: a manual review opens after failed attempts');
select throws_like(format($$ insert into profile.identity_verifications (practitioner_id, method, attempt_no, status, manual_review_reason)
                             values (%L, 'manual_review', 1, 'in_review', 'accessibility') $$, :'prc_2'),
                   '%uq_identity_verifications__one_open_review%', 'profile.identity_verifications.one_open_manual_review');
select throws_like(format($$ insert into profile.identity_verifications (practitioner_id, method, attempt_no, status, manual_review_reason,
                             requested_check_code) values (%L, 'manual_review', 1, 'in_review', 'accessibility', 'upload_passport_photo') $$, :'prc_1'),
                   '%ck_identity_verifications__requested_check_code%', 'profile.c15_no_biometric_storage: a manual review never requests an uploaded document (R-091)');
select throws_like(format($$ insert into profile.identity_verifications (practitioner_id, method, attempt_no, status, provider, vendor_session_ref,
                             completed_at) values (%L, 'provider', 1, 'passed', 'didit', 'sess-canary-3', now()) $$, :'prc_1'),
                   '%ck_identity_verifications__passed%', 'profile.identity_verifications.pass_needs_decision_record');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('profile.identity_verifications'), 2, 'profile.rls.identity_verifications_owner_reads_own');
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('profile.identity_verifications'), 0, 'profile.rls.identity_verifications_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('profile.identity_verifications'), 0, 'profile.rls.identity_verifications_lab_denied');
select tests.act_as_staff(:'stf_vo');
select is(tests.visible_count('profile.identity_verifications'), 2, 'profile.rls.identity_verifications_staff_with_grant_reads');
select tests.act_as_staff(:'stf_support');
select is(tests.visible_count('profile.identity_verifications'), 0, 'profile.rls.identity_verifications_staff_without_grant_denied');
select tests.reset_actor();

select * from finish();
rollback;
