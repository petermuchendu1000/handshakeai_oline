-- profile.credentials and profile.credential_verifications (11 §2.2, §3.3, §6.2, §10.1 PRF-1, PRF-2, PRF-5, PRF-9;
-- C16, C4): verification evidence rules, human adverse outcomes, two-person referral, append-only ledger, primary-grade
-- counting, column grants on the encrypted number and field-scoped staff reads.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_staff(array['verification_officer']) as stf_vo \gset
select tests.make_staff(array['support_agent']) as stf_support \gset

insert into profile.fields (id, slug, label, depth, introduced_in_version)
values ('0192f2a0-0000-7000-8000-00000000f001', 't-medicine', 'Medicine', 0, 1),
       ('0192f2a0-0000-7000-8000-00000000f002', 't-law', 'Law', 0, 1);
insert into profile.credential_types (id, code, label, category, requires_number, counts_for_cred_ver, introduced_in_version)
values ('0192f2a0-0000-7000-8000-00000000c001', 't_medical_licence', 'Medical licence', 'licence', true, true, 1),
       ('0192f2a0-0000-7000-8000-00000000c002', 't_employment_senior_engineer', 'Senior engineer', 'employment', false, false, 1);
select throws_like($$ update profile.credential_types set counts_for_cred_ver = true where code = 't_employment_senior_engineer' $$,
                   '%ck_credential_types__employment_not_cred_ver%', 'profile.c16_secondary_evidence_excluded_from_cred_ver: employment facts never count (D-42)');
insert into profile.registries (id, name, jurisdiction_code, kind, adapter_key)
values ('0192f2a0-0000-7000-8000-00000000e001', 'Canary state medical board lookup', 'US-CA', 'api', 'canary.board');

insert into profile.credentials (id, practitioner_id, credential_type_id, field_id, jurisdiction_code, issuer_name,
                                 number_ciphertext, number_last4, number_hmac, status)
values ('0192f2a0-0000-7000-8000-0000000c0d01', :'prc_1', '0192f2a0-0000-7000-8000-00000000c001', '0192f2a0-0000-7000-8000-00000000f001',
        'US-CA', 'Canary Medical Board', '\x01aa'::bytea, '1234', repeat('a', 64), 'checking'),
       ('0192f2a0-0000-7000-8000-0000000c0d02', :'prc_2', '0192f2a0-0000-7000-8000-00000000c002', '0192f2a0-0000-7000-8000-00000000f002',
        null, 'Canary Employer', null, null, null, 'checking');

-- ---------------------------------------------------------------------------------------------------------
-- PRF-1, C16: a verified result needs method, evidence item, grade and Decision Record.
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('profile');
select throws_like($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind, decided_by)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'registry_manual', 'verified', 'staff', gen_random_uuid()) $$,
                   '%ck_credential_verifications__%', 'profile.c16_verification_requires_method_and_evidence: verified without evidence is refused');
select throws_like($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind, decided_by,
                        evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'issuer_email', 'verified', 'staff', gen_random_uuid(),
                        gen_random_uuid(), gen_random_uuid()) $$,
                   '%ck_credential_verifications__verified_has_evidence%', 'profile.c16_verification_requires_method_and_evidence: verified without a grade is refused');
select throws_like($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, evidence_grade, decided_by_kind,
                        evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'registry_api', 'verified', 'primary', 'staff',
                        gen_random_uuid(), gen_random_uuid()) $$,
                   '%ck_credential_verifications__registry%', 'profile.c16_verification_requires_method_and_evidence: a registry method names its registry');
select throws_like($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, evidence_grade, decided_by_kind,
                        decided_by, evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d02', 'initial', 'document_review', 'verified', 'primary', 'staff',
                        gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) $$,
                   '%ck_credential_verifications__document_review_secondary%', 'profile.c16_secondary_evidence_excluded_from_cred_ver: document review is never primary (D-42)');
select lives_ok($$ insert into profile.credential_verifications (id, credential_id, attempt_kind, method, result, evidence_grade, registry_id,
                     decided_by_kind, evidence_item_id, decision_record_id, match_summary, match_summary_schema_version)
                   values ('0192f2a0-0000-7000-8000-0000000c1001', '0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'registry_api', 'verified', 'primary',
                     '0192f2a0-0000-7000-8000-00000000e001', 'system', gen_random_uuid(), gen_random_uuid(), '{"name":"exact"}', 1) $$,
                'profile.c16_verification_requires_method_and_evidence: an exact registry_api match with evidence and a DR is recorded by the system');
select lives_ok($$ insert into profile.credential_verifications (id, credential_id, attempt_kind, method, result, evidence_grade, decided_by_kind,
                     decided_by, evidence_item_id, decision_record_id)
                   values ('0192f2a0-0000-7000-8000-0000000c1002', '0192f2a0-0000-7000-8000-0000000c0d02', 'initial', 'document_review', 'verified', 'secondary',
                     'staff', gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) $$,
                'profile.c16_verification_requires_method_and_evidence: a staff document review records a secondary grade');

-- PRF-2, C4: adverse outcomes are human; forgery referral is two-person.
select throws_like($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind,
                        evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'issuer_email', 'unverifiable', 'system', gen_random_uuid(), gen_random_uuid()) $$,
                   '%ck_credential_verifications__human_adverse%', 'profile.c4_unverifiable_requires_human: a system actor cannot record unverifiable');
select throws_like($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind,
                        evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'issuer_email', 'forgery_referred', 'system', gen_random_uuid(), gen_random_uuid()) $$,
                   '%ck_credential_verifications__%', 'profile.c4_unverifiable_requires_human: a system actor cannot refer forgery');
select throws_like($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind, decided_by,
                        evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'issuer_email', 'verified_with_note', 'system', null,
                        gen_random_uuid(), gen_random_uuid()) $$,
                   '%ck_credential_verifications__%', 'profile.c4_unverifiable_requires_human: the system may only verify an exact registry_api match');
select throws_like(format($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind, decided_by,
                        evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'issuer_email', 'forgery_referred', 'staff', %L,
                        gen_random_uuid(), gen_random_uuid()) $$, tests.staff_member_id(:'stf_vo')),
                   '%ck_credential_verifications__forgery_two_person%', 'profile.two_person_referral: a forgery referral needs a second approver');
select throws_like(format($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind, decided_by,
                        second_approver_id, evidence_item_id, decision_record_id)
                      values ('0192f2a0-0000-7000-8000-0000000c0d01', 'initial', 'issuer_email', 'forgery_referred', 'staff', %L, %L,
                        gen_random_uuid(), gen_random_uuid()) $$, :'stf_vo', :'stf_vo'),
                   '%ck_credential_verifications__second_approver%', 'profile.two_person_referral: the second approver differs from the decider');
select lives_ok(format($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind, decided_by,
                     second_approver_id, evidence_item_id, decision_record_id)
                   values ('0192f2a0-0000-7000-8000-0000000c0d01', 'ts_reverification', 'issuer_email', 'forgery_referred', 'staff', %L, %L,
                     gen_random_uuid(), gen_random_uuid()) $$, :'stf_vo', :'stf_support'),
                'profile.two_person_referral: two different humans may refer');
select lives_ok($$ insert into profile.credential_verifications (credential_id, attempt_kind, method, result, decided_by_kind, registry_id)
                   values ('0192f2a0-0000-7000-8000-0000000c0d01', 'scheduled_recheck', 'registry_api', 'registry_unavailable', 'system',
                     '0192f2a0-0000-7000-8000-00000000e001') $$,
                'profile.c16_verification_requires_method_and_evidence: an unavailable registry is recorded without a DR');
update profile.credentials set status = 'verified', verified_at = now(), current_verification_id = '0192f2a0-0000-7000-8000-0000000c1001'
 where id = '0192f2a0-0000-7000-8000-0000000c0d01';
update profile.credentials set status = 'verified', verified_at = now(), current_verification_id = '0192f2a0-0000-7000-8000-0000000c1002'
 where id = '0192f2a0-0000-7000-8000-0000000c0d02';
select throws_like($$ insert into profile.credentials (practitioner_id, credential_type_id, issuer_name, number_ciphertext, number_hmac)
                      select practitioner_id, credential_type_id, issuer_name, '\x02'::bytea, number_hmac from profile.credentials
                       where id = '0192f2a0-0000-7000-8000-0000000c0d01' $$,
                   '%uq_credentials__practitioner_id__number_hmac%', 'profile.credentials.no_own_duplicate (E-03 duplicate)');
select tests.reset_actor();

-- PRF-5: the verification ledger is append-only for every role.
select * from tests.assert_append_only('profile.credential_verifications');

-- PRF-9: only primary-grade results on counting types count toward LG-CRED-VER.
select tests.act_as_system();
select is((select count(*)::int from profile.rv_credentials where counts_for_cred_ver), 1,
          'profile.c16_secondary_evidence_excluded_from_cred_ver: only the primary registry result counts');
select is((select coalesce(sum(verified_primary_count), 0)::int from profile.rv_credential_mix), 1,
          'profile.c16_secondary_evidence_excluded_from_cred_ver: the credential mix counts primary verified credentials only');
select ok((select count(*) from profile.rv_credential_verification_turnaround) >= 0, 'profile.rls.rv_credential_verification_turnaround_system_reads');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (11 §6.2)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('profile.credentials'), 1, 'profile.rls.credentials_owner_reads_own');
select is((select number_last4 from profile.credentials), '1234', 'profile.rls.credentials_owner_sees_last4');
select throws_ok($$ select number_ciphertext from profile.credentials $$, '42501', null, 'profile.rls.credentials_owner_never_reads_ciphertext');
select throws_ok($$ select number_hmac from profile.credentials $$, '42501', null, 'profile.rls.credentials_owner_never_reads_hmac');
select is(tests.visible_count('profile.credential_verifications'), 3, 'profile.rls.credential_verifications_owner_reads_own');
select throws_ok($$ update profile.credentials set status = 'verified' $$, '42501', null, 'profile.rls.credentials_owner_cannot_write');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('profile.credentials', format('practitioner_id = %L', :'prc_1')), 0, 'profile.rls.credentials_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('profile.credentials'), 0, 'profile.rls.credentials_lab_denied');
select is(tests.visible_count('profile.credential_verifications'), 0, 'profile.rls.credential_verifications_lab_denied');
select tests.act_as_staff(:'stf_vo');
select ok(tests.visible_count('profile.credentials') >= 2, 'profile.rls.credentials_staff_with_grant_reads');
select ok(tests.visible_count('profile.credential_verifications') >= 4, 'profile.rls.credential_verifications_staff_with_grant_reads');
select tests.act_as_staff(:'stf_support');
select is(tests.visible_count('profile.credentials'), 0, 'profile.rls.credentials_staff_without_grant_denied');
select tests.reset_actor();

-- Field scope: a grant on another field sees nothing of this field (11 §6.1).
select tests.make_staff(array['verification_officer'], null, array['0192f2a0-0000-7000-8000-00000000f002'::uuid]) as stf_law \gset
select tests.act_as_staff(:'stf_law');
select is(tests.visible_count('profile.credentials'), 1, 'profile.rls.credentials_staff_field_scoped');
select tests.act_as_anon();
select throws_ok($$ select * from profile.credentials $$, '42501', null, 'profile.rls.credentials_anon_denied');
select tests.act_as_system();
select ok(tests.visible_count('profile.credentials') >= 2, 'profile.rls.credentials_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
