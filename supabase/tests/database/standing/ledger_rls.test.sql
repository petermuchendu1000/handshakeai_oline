-- standing.dr_append_only_all_roles (18 §10.1 STD-1) and the 18 §6.2 read policies of the kernel tables.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(36);

-- Taxonomy v1 is published by migration 20261010590000; this stays for older databases and is a no-op once it is
-- (a published version is frozen, so the update must not touch it).
update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft';
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as other_prc \gset
select tests.make_staff(array['ts_lead']) as ts_lead \gset
select tests.make_staff(array['legal_approver']) as legal \gset
select tests.make_staff(array['support_agent']) as support \gset
select tests.make_tenant('A') as lab_a \gset

insert into platform.files (id, bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id,
                            classification, declared_mime_type, max_size_bytes, size_bytes, sha256, status, scan_status)
values ('0192f2a0-0000-7000-8000-00000000c001', 'evidence',
        'p/' || :'prc' || '/standing/evidence_item/0192f2a0-0000-7000-8000-00000000c001/x', 'practitioner', :'prc',
        'standing', 'evidence_item', '0192f2a0-0000-7000-8000-00000000c001', 'pii_indirect', 'application/pdf', 1000, 10,
        repeat('5', 64), 'available', 'clean');
select tests.act_as_writer('ops');
select evidence_item_id as evd from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000c001', 'source', 'ts_case', 'mediaKind', 'document',
  'capturedBy', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead'), 'subjectPractitionerId', :'prc')) \gset
select tests.act_as_writer('standing');
select decision_record_id as dr from standing.record_decision(jsonb_build_object(
  'action', 'RESTRICT/impose', 'producerModule', 'standing', 'commandName', 'ops.ApproveRestriction',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead', 'role', 'ts_lead'),
  'reasonCode', 'RESTRICT/account_sharing', 'reasoning', 'The account was used from two identities on the same brief, see the report.',
  'evidence', jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd')),
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()), 'subjectPractitionerId', :'prc',
  'secondApproverUserId', :'legal', 'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'text', 'Restricted.'),
  'reviewRoute', jsonb_build_object('type', 'appeal', 'slaCode', 'SLA-APPEAL'))) \gset
-- A tenant decision that names no practitioner (lab members with audit:read see these, 18 §6.2).
select decision_record_id as dr_lab from standing.record_decision(jsonb_build_object(
  'action', 'REVIEW/close_information_request', 'producerModule', 'standing', 'commandName', 'standing.CloseInformationRequest',
  'commandExecutionId', gen_random_uuid(), 'actor', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead'),
  'reasonCode', 'REVIEW/upheld', 'reasoning', 'The information requested from the client was received and confirmed.',
  'subject', jsonb_build_object('type', 'other', 'id', gen_random_uuid()), 'labOrgId', :'lab_a')) \gset
select tests.reset_actor();
insert into standing.decision_chain_days (chain_day, dr_count, first_dr_id, last_dr_id, last_row_sha256,
                                          prev_day_root_sha256, day_root_sha256, sealed_at)
select (now() at time zone 'UTC')::date - 5, 0, null, null, standing.day_genesis_sha256((now() at time zone 'UTC')::date - 5),
       repeat('0', 64), standing.day_root_sha256(repeat('0', 64), (now() at time zone 'UTC')::date - 5, 0,
                                                 standing.day_genesis_sha256((now() at time zone 'UTC')::date - 5)), now();
select id as cxd from standing.decision_chain_days limit 1 \gset
select tests.act_as_writer('standing');
insert into standing.decision_chain_anchors (chain_day_id, provider, attempt_no, status) values (:'cxd', 'freetsa_rfc3161', 1, 'requested');
insert into standing.decision_chain_verifications (chain_day_id, run_kind, result, checked_rows, verifier_version)
values (:'cxd', 'daily', 'ok', 0, 'test');
select tests.reset_actor();

-- Append-only: update, delete and truncate fail for every role (3 assertions per table).
select tests.assert_append_only('standing.decision_records');
select tests.assert_append_only('standing.evidence_items');
select tests.assert_append_only('standing.evidence_citations');
select tests.assert_append_only('standing.decision_chain_anchors');
select tests.assert_append_only('standing.decision_chain_verifications');
select tests.assert_append_only('standing.decision_record_texts');

-- decision_records reads (18 §6.2).
select tests.act_as_staff(:'ts_lead');
select is(tests.visible_count('standing.decision_records'), 2, 'standing.rls.decision_records_staff_with_grant_reads');
select tests.act_as_staff(:'support');
select is(tests.visible_count('standing.decision_records'), 0, 'standing.rls.decision_records_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('standing.decision_records'), 0, 'standing.rls.decision_records_owner_reads_through_queries_only');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_security_reviewer'), :'lab_a');
select results_eq($$ select id from standing.decision_records $$, format($$ values (%L::uuid) $$, :'dr_lab'),
                  'standing.rls.decision_records_lab_reads_tenant_decisions_without_practitioner');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('standing.decision_records'), 0, 'standing.rls.decision_records_lab_without_audit_read_denied');
select tests.act_as_anon();
select throws_like($$ select count(*) from standing.decision_records $$, '%permission denied%', 'standing.rls.decision_records_anon_denied');
select tests.act_as_system();
select is(tests.visible_count('standing.decision_records'), 2, 'standing.rls.decision_records_system_reads');

-- Texts: staff with decision_records:read; never practitioners or other staff directly.
select tests.act_as_staff(:'ts_lead');
select ok(tests.visible_count('standing.decision_record_texts') >= 2, 'standing.rls.decision_record_texts_staff_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('standing.decision_record_texts'), 0, 'standing.rls.decision_record_texts_owner_denied');

-- Evidence: the subject practitioner reads items cited visibly to them; another practitioner reads nothing.
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('standing.evidence_items'), 1, 'standing.rls.evidence_items_owner_visible_reads');
select tests.act_as_practitioner(:'other_prc');
select is(tests.visible_count('standing.evidence_items'), 0, 'standing.rls.evidence_items_other_practitioner_denied');
select tests.act_as_staff(:'ts_lead');
select is(tests.visible_count('standing.evidence_items'), 1, 'standing.rls.evidence_items_staff_reads');

-- Chain tables: chain:read staff (35 R-115(c)) and system.
select tests.act_as_staff(:'legal');
select is(tests.visible_count('standing.decision_chain_days'), 1, 'standing.rls.decision_chain_days_auditor_reads');
select tests.act_as_staff(:'ts_lead');
select is(tests.visible_count('standing.decision_chain_days'), 0, 'standing.rls.decision_chain_days_staff_without_chain_read_denied');

-- Taxonomy: staff and system read; practitioners and writers of other modules do not.
select tests.act_as_staff(:'support');
select ok(tests.visible_count('standing.reason_codes') > 0 and tests.visible_count('standing.decision_action_types') > 0,
          'standing.rls.reason_codes_staff_reads');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('standing.reason_codes'), 0, 'standing.rls.reason_codes_practitioner_denied');
select tests.reset_actor();

-- Reference data (35 R-112): 50 families; the published taxonomy freezes.
select is((select count(*)::int from standing.reason_code_families), 50, 'standing.reason_code_families_seeded');
select throws_like($$ update standing.reason_codes set description = 'changed' where family = 'RESTRICT' $$,
                   'STANDING.REASON_CODE_VERSION_FROZEN%', 'standing.reason_codes_frozen_with_published_version');

select * from finish();
rollback;
