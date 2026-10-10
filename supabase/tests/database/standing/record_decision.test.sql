-- standing.RecordDecision and standing.AttachEvidence kernel guards (18 §4.1 step 2, §5.1, §10.1).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(31);

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['ts_lead']) as ts_lead \gset
select tests.make_staff(array['legal_approver']) as legal \gset

-- A valid C4 restriction input; each case below breaks one thing.
create temp table base on commit drop as
select jsonb_build_object(
  'action', 'RESTRICT/impose', 'producerModule', 'standing', 'commandName', 'ops.ApproveRestriction',
  'actor', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead', 'role', 'ts_lead'),
  'reasonCode', 'RESTRICT/account_sharing',
  'reasoning', 'The account was used from two identities on the same brief, see the attached report.',
  'subject', jsonb_build_object('type', 'restriction', 'id', gen_random_uuid()), 'subjectPractitionerId', :'prc',
  'secondApproverUserId', :'legal', 'secondApproverRole', 'legal_approver',
  'snapshot', jsonb_build_object('templateVersionId', gen_random_uuid(), 'channel', 'page', 'text', 'Your account is restricted while we review it.'),
  'reviewRoute', jsonb_build_object('type', 'appeal', 'slaCode', 'SLA-APPEAL')) as j;
grant select on base to public;

-- Runs record_decision as writer_standing with the base input changed by p_patch (keys set to null are removed).
create function pg_temp.rd(p_patch jsonb) returns text language plpgsql as $$
declare
  v jsonb := (select j from base) || jsonb_build_object('commandExecutionId', gen_random_uuid());
  k text;
  r text;
begin
  for k in select jsonb_object_keys(p_patch) loop
    if p_patch -> k = 'null'::jsonb then v := v - k; else v := v || jsonb_build_object(k, p_patch -> k); end if;
  end loop;
  perform set_config('role', 'writer_standing', true);
  select decision_record_ref into r from standing.record_decision(v);
  perform set_config('role', 'none', true);
  return r;
end $$;
grant execute on function pg_temp.rd(jsonb) to public;

-- A code that is not in the published taxonomy records nothing (18 §3.7): the lookup joins only the published
-- version, so a code held in a draft version and an unknown code both fail the same way. Taxonomy v1 is published
-- by migration 20261010590000, so the case is made with a code no version holds.
select throws_like($$ select pg_temp.rd('{"reasonCode":"RESTRICT/not_in_any_version"}') $$, 'STANDING.REASON_CODE_NOT_CURRENT%',
                   'standing.record_decision: a reason code outside the published taxonomy records nothing');
-- Taxonomy v1 is published by migration 20261010590000; this stays for older databases and is a no-op once it is
-- (a published version is frozen, so the update must not touch it).
update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft';

-- Evidence: a clean, hashed file; a detector-only item for C16.
insert into platform.files (id, bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id,
                            classification, declared_mime_type, max_size_bytes, size_bytes, sha256, status, scan_status)
select f.id, 'evidence', 'p/' || :'prc' || '/standing/evidence_item/' || f.id || '/' || f.id, 'practitioner', :'prc',
       'standing', 'evidence_item', f.id, 'pii_indirect', 'application/pdf', 1000000, 100, f.sha, f.status, f.scan
  from (values ('0192f2a0-0000-7000-8000-00000000f001'::uuid, repeat('1', 64), 'available', 'clean'),
               ('0192f2a0-0000-7000-8000-00000000f002'::uuid, repeat('2', 64), 'available', 'clean'),
               ('0192f2a0-0000-7000-8000-00000000f003'::uuid, repeat('3', 64), 'scanning', 'pending'),
               ('0192f2a0-0000-7000-8000-00000000f004'::uuid, repeat('4', 64), 'available', 'clean')) as f(id, sha, status, scan);

select tests.act_as_writer('ops');
select evidence_item_id as evd_report from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000f001', 'source', 'ts_case', 'mediaKind', 'document',
  'capturedBy', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead'), 'subjectPractitionerId', :'prc')) \gset
select evidence_item_id as evd_detector from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000f002', 'source', 'authenticity_detector', 'mediaKind', 'json_snapshot',
  'capturedBy', jsonb_build_object('kind', 'system'), 'actor', jsonb_build_object('kind', 'system', 'systemJob', 'quality.detect'),
  'subjectPractitionerId', :'prc')) \gset
select is((select is_existing from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000f001', 'source', 'ts_case', 'mediaKind', 'document',
  'capturedBy', jsonb_build_object('kind', 'staff', 'userId', :'ts_lead')))), true,
  'standing.attach_evidence: idempotent on file_id');
select throws_like($$ select * from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000f003', 'source', 'ts_case', 'mediaKind', 'document',
  'capturedBy', jsonb_build_object('kind', 'system'))) $$, 'STANDING.FILE_NOT_CLEAN%',
  'standing.attach_evidence: a file not scanned clean is refused');
select throws_like($$ select * from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000f004', 'contentSha256', repeat('9', 64), 'source', 'ts_case',
  'mediaKind', 'document', 'capturedBy', jsonb_build_object('kind', 'system'))) $$, 'STANDING.HASH_MISMATCH%',
  'standing.attach_evidence: the content hash must equal the file''s SHA-256');
select throws_like($$ select * from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-00000000f004', 'source', 'ts_case', 'mediaKind', 'image',
  'capturedBy', jsonb_build_object('kind', 'system'))) $$, 'STANDING.DESCRIPTION_REQUIRED%',
  'standing.attach_evidence: images need a description (A-22)');
select tests.reset_actor();
select is((select content_sha256::text from standing.evidence_items where id = :'evd_report'), repeat('1', 64),
          'standing.attach_evidence: the evidence row copies the file''s SHA-256');
select is((select count(*)::int from platform.audit_log where object_type = 'evidence_item' and object_id = :'evd_report'), 1,
          'standing.attach_evidence: writes an audit row (no domain event)');

create temp table ev on commit drop as
select jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd_report', 'visible', true)) as one,
       jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd_detector', 'visible', true)) as detector_only,
       jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd_report', 'visible', false)) as hidden_no_reason,
       jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd_report', 'visible', false,
                                            'redactionReasonCode', 'reporter_protection', 'redactionNote', 'Reporter identity withheld.')) as hidden;
grant select on ev to public;

-- Guards in the order of 18 §4.1 step 2.
select throws_like($$ select pg_temp.rd('{"action":"RESTRICT/nonexistent"}') $$, 'STANDING.UNKNOWN_ACTION%',
                   'standing.record_decision: unregistered action');
select throws_like($$ select pg_temp.rd('{"producerModule":"pay"}') $$, 'STANDING.UNKNOWN_ACTION%',
                   'standing.record_decision: the action belongs to another module');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'reasonCode', 'PAY-ADJ/time_underpaid')) $$,
                   'STANDING.REASON_CODE_FAMILY_MISMATCH%', 'standing.record_decision: reason-code family not allowed for the action');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'reasoning', 'Too short.')) $$,
                   'STANDING.REASONING_TOO_SHORT%', 'standing.record_decision: reasoning below the action minimum');
select throws_like($$ select pg_temp.rd('{}') $$, 'STANDING.EVIDENCE_REQUIRED%',
                   'standing.restriction_requires_reason_evidence_route: a C4 action without evidence is refused');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select hidden_no_reason from ev))) $$,
                   'STANDING.REDACTION_REASON_REQUIRED%', 'standing.hidden_evidence_has_redaction_reason: hidden evidence needs a redaction reason');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'reviewRoute', null)) $$,
                   'STANDING.REVIEW_ROUTE_REQUIRED%', 'standing.c4_action_requires_review_route: a C4 action without a review route is refused');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'secondApproverUserId', null)) $$,
                   'STANDING.SECOND_APPROVER_REQUIRED%', 'standing.restriction_requires_reason_evidence_route: two-person actions need a second approver');
select throws_like(format($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'secondApproverUserId', %L)) $$, :'ts_lead'),
                   'STANDING.SECOND_APPROVER_SAME_AS_ACTOR%', 'standing.record_decision: the second approver differs from the actor');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev),
                        'actor', jsonb_build_object('kind', 'system', 'systemJob', 'ops.auto'))) $$,
                   'STANDING.AUTOMATED_ACTOR_NOT_ALLOWED%', 'standing.adverse_system_action_authorised: an adverse system action needs a human DR');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'snapshot', null)) $$,
                   'STANDING.SNAPSHOT_REQUIRED%', 'standing.record_decision: notifying actions carry the practitioner snapshot');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'commitments', jsonb_build_array('C4'))) $$,
                   'STANDING.COMMITMENTS_REMOVED%', 'standing.record_decision: default commitments may only be added to');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select detector_only from ev), 'reasonCode', 'RESTRICT/undisclosed_ai_use')) $$,
                   'STANDING.DETECTOR_ONLY_EVIDENCE%', 'standing.ai_use_restriction_requires_non_detector_evidence: detector output alone is refused (C16)');
select throws_like($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'reversesDrId', gen_random_uuid(), 'reversalKind', 'reverse')) $$,
                   'STANDING.REVERSAL_TARGET_INVALID%', 'standing.record_decision: a reversal targets an existing DR of the same subject');

-- Valid decisions: visible evidence; hidden evidence with a redaction reason; detector plus a report for C16.
select lives_ok($$ select pg_temp.rd(jsonb_build_object('evidence', (select one from ev), 'commitments', jsonb_build_array('C5','C4','C16'))) $$,
                'standing.restriction_requires_reason_evidence_route: reason, evidence, review route and two people record the DR');
select lives_ok($$ select pg_temp.rd(jsonb_build_object('evidence', (select hidden from ev))) $$,
                'standing.hidden_evidence_has_redaction_reason: hidden evidence with a redaction reason is accepted');
select lives_ok(format($$ select pg_temp.rd(jsonb_build_object('reasonCode', 'RESTRICT/undisclosed_ai_use', 'evidence',
                  jsonb_build_array(jsonb_build_object('evidenceItemId', %L), jsonb_build_object('evidenceItemId', %L)))) $$,
                  :'evd_detector', :'evd_report'),
                'standing.ai_use_restriction_requires_non_detector_evidence: detector output with other evidence is accepted');
select is((select commitments from standing.decision_records order by chain_seq limit 1), array['C4','C5','C16'],
          'standing.record_decision: commitments are stored in canonical order');

-- Idempotent re-entry and a system action executing a human DR.
select id as human_dr, command_execution_id as exec from standing.decision_records order by chain_seq limit 1 \gset
select tests.act_as_writer('standing');
select results_eq(format($$ select decision_record_id, is_existing from standing.record_decision(jsonb_build_object('commandExecutionId', %L)) $$, :'exec'),
                  format($$ values (%L::uuid, true) $$, :'human_dr'),
                  'standing.record_decision: a retried command gets the existing DR');
select lives_ok(format($$ select * from standing.record_decision((select j from base) || jsonb_build_object(
                  'commandExecutionId', gen_random_uuid(), 'evidence', (select one from ev),
                  'actor', jsonb_build_object('kind', 'system', 'systemJob', 'standing.interim_breach'), 'authorisedByDrId', %L)) $$, :'human_dr'),
                'standing.adverse_system_action_authorised: a system actor executing a human DR is accepted');
select tests.reset_actor();

-- Other modules call the kernel through EXECUTE only, for their own actions.
select tests.act_as_writer('pay');
select throws_like($$ select * from standing.record_decision((select j from base) || jsonb_build_object('commandExecutionId', gen_random_uuid(), 'evidence', (select one from ev))) $$,
                   'STANDING.UNKNOWN_ACTION%', 'standing.record_decision: writer_pay cannot record a standing action');
select throws_like($$ insert into standing.decision_records (id) values (gen_random_uuid()) $$, '%permission denied%',
                   'standing.dr_append_only_all_roles: writer roles hold no INSERT on decision_records');
select tests.reset_actor();

-- Claims and actor must agree when db.withActor set them.
select tests.act_as_staff(:'legal');
select tests.act_as_writer('standing');
select throws_like($$ select * from standing.record_decision((select j from base) || jsonb_build_object('commandExecutionId', gen_random_uuid(), 'evidence', (select one from ev))) $$,
                   'STANDING.ACTOR_MISMATCH%', 'standing.record_decision: the recorded actor is the request''s actor');
select tests.reset_actor();

select is((select count(*)::int from standing.decision_record_texts where kind = 'redaction_note'), 1,
          'standing.record_decision: redaction notes are stored as erasable texts by salted hash');

select * from finish();
rollback;
