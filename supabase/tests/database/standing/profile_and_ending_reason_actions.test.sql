-- 18 §2.2 `standing.decision_action_types` for module 11's eleven actions and module 14's five per-reason ending
-- actions (migrations `20261016180000_standing_seed_profile_decision_actions.sql` and
-- `20261016180100_standing_seed_staffing_ending_reason_actions.sql`; `35` R-112).
--
-- The sibling of `staffing_demand_and_work_actions.test.sql`, and for the same reason: a catalogue row is not the
-- claim worth testing. The claim is that the Decision Record each command records now WRITES, through the real
-- `standing.record_decision`, with the action, reason code, commitments, subject type and actor kind that command
-- actually passes. No module integration harness can prove this — every one of them stubs the `DecisionRecorder`,
-- which is how twenty-six uncatalogued actions sat under green suites.
--
-- Before these two migrations all sixteen answered `STANDING.UNKNOWN_ACTION`, and since no `consequential`
-- command may write without its DR, not one of them could complete:
--   * 11 — identity verification on every path (the vendor webhook could not record a pass, so a practitioner who
--     verified successfully stayed `processing` for ever), credential verification on every outcome, the
--     two-person forgery referral, credential expiry, and background-check clears;
--   * 14 — every ending notice issued under `client_paused`, `client_scope_reduced`, `engagement_complete`,
--     `practitioner_request` or `quality`, which is five of the seven reasons, so C2 Notice and Wind-Down Pay had
--     no path at all.
--
-- `plan(n)` is explicit, per 37 §15 and the working agreement: a `no_plan()` file that loses its tail to one
-- un-trapped error still reports "all subtests passed".
begin;
select plan(39);

-- ---------------------------------------------------------------------------------------
-- 1. The rows exist, and own the flags the migration headers argue from the documents.
-- ---------------------------------------------------------------------------------------
select is((select count(*)::int from standing.decision_action_types
            where owning_module = 'profile'
              and action = any (array['CRED/verify','CRED/request_info','CRED/unverifiable','CRED/expire',
                                      'CRED/refer_forgery','IDV/pass','IDV/manual_pass','IDV/request_check',
                                      'IDV/refer_ts','IDV/name_change','BGC/clear'])), 11,
          'standing.profile_decision_actions_seeded: all eleven actions of 11 sections 3.3, 3.4, 3.6 and 9.1 are catalogued to profile');

-- Three of these eleven are invisible to the module-graph check's literal scan — `profile.decisionActionFor()`
-- returns them, so they reach `recordDecision` as a bare identifier and appeared on no backlog.
select is((select count(*)::int from standing.decision_action_types
            where owning_module = 'profile'
              and action = any (array['CRED/verify','CRED/request_info','CRED/unverifiable'])), 3,
          'standing.profile_decision_actions_seeded: the three actions returned by decisionActionFor() are catalogued too');

select is((select count(*)::int from standing.decision_action_types where action like 'ENG-END/%'), 12,
          'standing.staffing_ending_reason_actions_seeded: all twelve ENG-END actions are catalogued, the five per-reason ones included');

-- `is_adverse` decides whether a `system` actor needs a human's authorising DR (18 §2.2, X6). Exact enumerations
-- on purpose: a flag that appears without being argued for in a migration header is one someone set by analogy.
select results_eq(
  $$ select action from standing.decision_action_types
      where owning_module = 'profile' and is_adverse order by action $$,
  $$ values ('CRED/refer_forgery'), ('CRED/unverifiable'), ('IDV/refer_ts') $$,
  'standing.profile_decision_actions_seeded: only the refused credential, the forgery referral and the impersonation referral are adverse');

select results_eq(
  $$ select action from standing.decision_action_types
      where action like 'ENG-END/%' and is_adverse order by action $$,
  $$ values ('ENG-END/client_paused'), ('ENG-END/client_scope_reduced'), ('ENG-END/hours_reduced'), ('ENG-END/quality') $$,
  'standing.staffing_ending_reason_actions_seeded: the three endings that take work away join hours_reduced as adverse');

select results_eq(
  $$ select action from standing.decision_action_types
      where owning_module = 'profile' and requires_second_approver order by action $$,
  $$ values ('CRED/refer_forgery'), ('IDV/refer_ts') $$,
  'standing.profile_decision_actions_seeded: only the two referrals 11 gives a second person require a second approver');

-- `is_c4` makes the kernel demand BOTH an evidence citation and a review route. Not one of the sixteen commands
-- passes `reviewRoute`, and `reviewRoute` is `{type, slaCode}` with both required while NO account-review SLA
-- definition exists — so a true flag would refuse the very commands these rows exist to unblock. Both migration
-- headers report that gap and name what closes it. This assertion pins the deliberate state, so flipping a flag
-- without the route fails here rather than in production.
select is((select count(*)::int from standing.decision_action_types
            where (owning_module = 'profile' or action like 'ENG-END/%') and is_c4), 0,
          'standing.profile_decision_actions_seeded: no profile or ending action claims C4 while no command can pass a review route');

-- The actions 11 and 14 restrict to a machine: the vendor ACL, the expiry job, and the planned-end job.
select results_eq(
  $$ select action from standing.decision_action_types
      where (owning_module = 'profile' or action like 'ENG-END/%')
        and allowed_actor_kinds = array['system'] order by action $$,
  $$ values ('CRED/expire'), ('ENG-END/engagement_complete'), ('IDV/pass') $$,
  'standing.profile_decision_actions_seeded: exactly the three machine-only actions are restricted to the system actor');

-- 14 section 9.1: "RequestPlacementEnd | practitioner (own); delivery_lead recording a practitioner's request".
select ok((select 'practitioner' = any (allowed_actor_kinds) and 'staff' = any (allowed_actor_kinds)
             from standing.decision_action_types where action = 'ENG-END/practitioner_request'),
          'standing.staffing_ending_reason_actions_seeded: ENG-END/practitioner_request admits the practitioner and the delivery lead');

select is((select count(*)::int from standing.reason_codes where family in ('CRED','IDV','BGC')), 13,
          'standing.profile_reason_codes_seeded: all thirteen codes the profile commands cite are published');

-- ---------------------------------------------------------------------------------------
-- 2. End to end: the real `standing.record_decision`, with each command's own action, reason code, commitments,
--    subject type and actor kind. A returned `DR-…` ref is the proof.
-- ---------------------------------------------------------------------------------------
select tests.make_staff(array['verification_officer']) as vo \gset
select tests.make_staff(array['ts_lead']) as ts \gset
select tests.make_staff(array['delivery_lead']) as lead \gset
select tests.make_practitioner() as prc \gset
select tests.practitioner_user(:'prc'::uuid) as prc_user \gset
select tests.make_tenant('CANARY-LAB-PEAR') as lab \gset

create function pg_temp.dr(p_module text, p_action text, p_reason text, p_subject text, p_actor jsonb,
                           p_commitments text[], p_reasoning text, p_extra jsonb default '{}'::jsonb)
returns text language plpgsql as $$
declare
  r text;
begin
  perform set_config('role', 'writer_' || p_module, true);
  select decision_record_ref into r from standing.record_decision(
    jsonb_build_object(
      'action', p_action, 'producerModule', p_module, 'commandName', p_module || '.Canary',
      'actor', p_actor, 'reasonCode', p_reason, 'reasoning', p_reasoning,
      'subject', jsonb_build_object('type', p_subject, 'id', gen_random_uuid()),
      'commitments', to_jsonb(p_commitments),
      'commandExecutionId', gen_random_uuid()) || p_extra);
  perform set_config('role', 'none', true);
  return r;
end $$;
grant execute on function pg_temp.dr(text, text, text, text, jsonb, text[], text, jsonb) to public;

-- The same, returning the id, so an adverse system decision can carry the human DR that authorised it (X6).
create function pg_temp.dr_id(p_module text, p_action text, p_reason text, p_subject text, p_actor jsonb,
                              p_commitments text[], p_reasoning text, p_extra jsonb default '{}'::jsonb)
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  perform set_config('role', 'writer_' || p_module, true);
  select decision_record_id into v from standing.record_decision(
    jsonb_build_object(
      'action', p_action, 'producerModule', p_module, 'commandName', p_module || '.Canary',
      'actor', p_actor, 'reasonCode', p_reason, 'reasoning', p_reasoning,
      'subject', jsonb_build_object('type', p_subject, 'id', gen_random_uuid()),
      'commitments', to_jsonb(p_commitments),
      'commandExecutionId', gen_random_uuid()) || p_extra);
  perform set_config('role', 'none', true);
  return v;
end $$;
grant execute on function pg_temp.dr_id(text, text, text, text, jsonb, text[], text, jsonb) to public;

-- One review-record evidence item, for the quality ending. 14 §4.13 requires review-record evidence (E-26), and
-- the taxonomy enforces it through the REASON CODE rather than through `is_c4`: `ENG-END/quality` is the only
-- code in this set with `standalone_banned` and `min_evidence_count = 1`, so `standing.record_decision` refuses a
-- quality ending that cites no evidence whatever the action's flags say. Both halves are asserted below.
insert into platform.files (id, bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id,
                            classification, declared_mime_type, max_size_bytes, size_bytes, sha256, status, scan_status)
values ('0192f2a0-0000-7000-8000-0000000b0001', 'evidence', 'p/' || :'prc' || '/standing/evidence_item/0192f2a0-0000-7000-8000-0000000b0001/f',
        'practitioner', :'prc', 'standing', 'evidence_item', '0192f2a0-0000-7000-8000-0000000b0001', 'pii_indirect', 'application/pdf',
        1000000, 100, repeat('6', 64), 'available', 'clean');
select tests.act_as_writer('standing');
select evidence_item_id as evd from standing.attach_evidence(jsonb_build_object(
  'fileId', '0192f2a0-0000-7000-8000-0000000b0001', 'source', 'review', 'mediaKind', 'document',
  'capturedBy', jsonb_build_object('kind', 'staff', 'userId', :'lead'), 'subjectPractitionerId', :'prc')) \gset

\set DRREF '^DR-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$'

-- 11 section 3.3 RecordCredentialVerification: `verified` by the system on an exact registry match, and by a
-- verification officer. Both pass ['C16','C11'].
select matches(pg_temp.dr('profile', 'CRED/verify', 'CRED/verified_primary_record', 'credential',
                          jsonb_build_object('kind', 'system', 'systemJob', 'profile.check_credentials'),
                          array['C16','C11'], 'The registry returned an exact match on name, number and active status.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'proposedByRule', 'profile.registry_exact_match@v1')),
               :'DRREF', 'standing.profile_decision_actions_seeded: CRED/verify records under the system on an exact registry match (11 section 3.3)');
select matches(pg_temp.dr('profile', 'CRED/verify', 'CRED/verified_with_note', 'credential',
                          jsonb_build_object('kind', 'staff', 'userId', :'vo'::uuid, 'role', 'verification_officer'),
                          array['C16','C11'], 'Verified against the issuing registry by telephone; note recorded.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: CRED/verify records under a verification officer (11 section 9.1)');
select matches(pg_temp.dr('profile', 'CRED/request_info', 'CRED/information_needed', 'credential',
                          jsonb_build_object('kind', 'system', 'systemJob', 'profile.check_credentials'),
                          array['C16'], 'The registry returned a partial name match, so the practitioner is asked to confirm.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: CRED/request_info records and pauses the clock (11 section 3.3)');
select matches(pg_temp.dr('profile', 'CRED/unverifiable', 'CRED/not_verifiable', 'credential',
                          jsonb_build_object('kind', 'staff', 'userId', :'vo'::uuid, 'role', 'verification_officer'),
                          array['C16','C4'], 'The issuing body has no public register and did not answer two written requests.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: CRED/unverifiable records, adverse, under a staff actor (11 section 3.3)');
-- The job: a factual rule, never framed as an account review (D-42).
select matches(pg_temp.dr('profile', 'CRED/expire', 'CRED/expiry_date_passed', 'credential',
                          jsonb_build_object('kind', 'system', 'systemJob', 'profile.expire_credentials'),
                          array['C16'], 'The credential expiry date has passed.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'proposedByRule', 'profile.expire_credentials@v1')),
               :'DRREF', 'standing.profile_decision_actions_seeded: CRED/expire records under the expiry job (11 section 3.3)');
-- 11 section 9.1 ApproveForgeryReferral: approver is not the proposer, so a second approver is always passed.
select matches(pg_temp.dr('profile', 'CRED/refer_forgery', 'CRED/suspected_forgery', 'credential',
                          jsonb_build_object('kind', 'staff', 'userId', :'ts'::uuid, 'role', 'ts_lead'),
                          array['C4','C16'], 'Document metadata does not match the issuing body; referred to Trust and Safety.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'secondApproverUserId', :'vo'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: CRED/refer_forgery records with its second approver (11 section 9.1)');

-- 11 section 3.4 ApplyIdentityVerificationResult: the vendor ACL, system only.
select matches(pg_temp.dr('profile', 'IDV/pass', 'IDV/vendor_checks_passed', 'identity_verification',
                          jsonb_build_object('kind', 'system', 'systemJob', 'profile.apply_idv_result'),
                          array['C15'], 'The identity provider passed the document, liveness and face checks and the name matches the profile.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'proposedByRule', 'profile.idv_pass@v1')),
               :'DRREF', 'standing.profile_decision_actions_seeded: IDV/pass records under the vendor ACL (11 section 3.4)');
select matches(pg_temp.dr('profile', 'IDV/manual_pass', 'IDV/manual_review_passed', 'identity_verification',
                          jsonb_build_object('kind', 'staff', 'userId', :'vo'::uuid, 'role', 'verification_officer'),
                          array['C4','C15'], 'Live video check completed; the document and the person match.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: IDV/manual_pass records under a verification officer (11 section 3.4)');
select matches(pg_temp.dr('profile', 'IDV/request_check', 'IDV/further_check_requested', 'identity_verification',
                          jsonb_build_object('kind', 'staff', 'userId', :'vo'::uuid, 'role', 'verification_officer'),
                          array['C4'], 'One further assisted check is needed before this review can be decided.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: IDV/request_check records the one named further check (11 section 3.4)');
select matches(pg_temp.dr('profile', 'IDV/refer_ts', 'IDV/suspected_impersonation', 'identity_verification',
                          jsonb_build_object('kind', 'staff', 'userId', :'vo'::uuid, 'role', 'verification_officer'),
                          array['C4'], 'The document appears to belong to another person; referred to Trust and Safety.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'secondApproverUserId', :'ts'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: IDV/refer_ts records with its second approver (11 section 3.4)');
-- Both routes of ApplyLegalNameChange: inside the system IDV pass, and the staff command.
select matches(pg_temp.dr('profile', 'IDV/name_change', 'IDV/legal_name_change_verified', 'practitioner_identity',
                          jsonb_build_object('kind', 'system', 'systemJob', 'profile.apply_idv_result'),
                          array['C15'], 'A new identity verification matched the requested legal name exactly.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'proposedByRule', 'profile.idv_name_change@v1')),
               :'DRREF', 'standing.profile_decision_actions_seeded: IDV/name_change records on the system path (11 section 9.1)');
select matches(pg_temp.dr('profile', 'IDV/name_change', 'IDV/legal_name_change_verified', 'practitioner_identity',
                          jsonb_build_object('kind', 'staff', 'userId', :'vo'::uuid, 'role', 'verification_officer'),
                          array['C15'], 'Verified document presented in person; the legal name is updated.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: IDV/name_change records on the staff path (11 section 9.1)');

select matches(pg_temp.dr('profile', 'BGC/clear', 'BGC/report_reviewed_clear', 'background_check',
                          jsonb_build_object('kind', 'staff', 'userId', :'vo'::uuid, 'role', 'verification_officer'),
                          array['C4'], 'Report reviewed in full; nothing to act on.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid)),
               :'DRREF', 'standing.profile_decision_actions_seeded: BGC/clear records under a verification officer (11 section 3.6)');

-- 14: the five per-reason ending actions. The staff path first.
select matches(pg_temp.dr('staffing', 'ENG-END/client_paused', 'ENG-END/client_paused', 'ending_notice',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2'], 'Ending notice issued under the approved batch, with the wind-down amount computed at issue.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_ending_reason_actions_seeded: ENG-END/client_paused records under the delivery lead');
-- …and the job path, which is adverse and therefore must carry the finance approver's own batch-approval DR.
select matches(pg_temp.dr('staffing', 'ENG-END/client_paused', 'ENG-END/client_paused', 'ending_notice',
                          jsonb_build_object('kind', 'system', 'systemJob', 'staffing.run_ending_notice_batches'),
                          array['C2'], 'Ending notice issued under the approved batch, with the wind-down amount computed at issue.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid,
                                             'authorisedByDrId',
                                             pg_temp.dr_id('staffing', 'ENG-END/approve_batch', 'ENG-END/client_paused', 'ending_notice_batch',
                                                           jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                                                           array['C2'], 'Batch checked and approved for issue.',
                                                           jsonb_build_object('labOrgId', :'lab'::uuid)))),
               :'DRREF', 'standing.staffing_ending_reason_actions_seeded: ENG-END/client_paused records from the job carrying its human batch approval (X6)');
select matches(pg_temp.dr('staffing', 'ENG-END/client_scope_reduced', 'ENG-END/client_scope_reduced', 'ending_notice',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2'], 'Ending notice issued under the approved batch, with the wind-down amount computed at issue.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_ending_reason_actions_seeded: ENG-END/client_scope_reduced records under the delivery lead');
-- 14 section 9.1 IssuePlannedEndNotices is a system command, and a planned end is not adverse, so it needs no
-- authorising human DR.
select matches(pg_temp.dr('staffing', 'ENG-END/engagement_complete', 'ENG-END/engagement_complete', 'placement',
                          jsonb_build_object('kind', 'system', 'systemJob', 'staffing.issue_planned_end_notices'),
                          array['C2'], 'The engagement reaches its planned end date, stated in the offer.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid,
                                             'proposedByRule', 'planned_end:notice_days')),
               :'DRREF', 'standing.staffing_ending_reason_actions_seeded: ENG-END/engagement_complete records under the planned-end job (14 section 9.1)');
select matches(pg_temp.dr('staffing', 'ENG-END/practitioner_request', 'ENG-END/practitioner_request', 'placement',
                          jsonb_build_object('kind', 'practitioner', 'userId', :'prc_user'::uuid),
                          array['C2'], 'The practitioner asked to end the engagement on this date.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_ending_reason_actions_seeded: ENG-END/practitioner_request records under the practitioner (14 section 9.1)');
select matches(pg_temp.dr('staffing', 'ENG-END/practitioner_request', 'ENG-END/practitioner_request', 'placement',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2'], 'The practitioner asked to end the engagement on this date.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid)),
               :'DRREF', 'standing.staffing_ending_reason_actions_seeded: ENG-END/practitioner_request records under the lead recording the request (14 section 9.1)');
select matches(pg_temp.dr('staffing', 'ENG-END/quality', 'ENG-END/quality', 'ending_notice',
                          jsonb_build_object('kind', 'staff', 'userId', :'lead'::uuid, 'role', 'delivery_lead'),
                          array['C2','C4'], 'Ending notice issued under the approved batch, with the wind-down amount computed at issue.',
                          jsonb_build_object('subjectPractitionerId', :'prc'::uuid, 'labOrgId', :'lab'::uuid,
                                             'evidence', jsonb_build_array(jsonb_build_object('evidenceItemId', :'evd', 'visible', true)))),
               :'DRREF', 'standing.staffing_ending_reason_actions_seeded: ENG-END/quality records with its review-record evidence, which no ending notice could do before');
-- C4's EVIDENCE half is live on the quality ending even though `is_c4` is false, because the reason code carries
-- `standalone_banned` and `min_evidence_count = 1`. Only C4's review-route half waits on an account-review SLA
-- definition. This is the assertion that distinguishes the two, so nobody reads `is_c4 = false` as "no evidence
-- is required" and relaxes the command.
select throws_like($$ select pg_temp.dr('staffing', 'ENG-END/quality', 'ENG-END/quality', 'ending_notice',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['delivery_lead']), 'role', 'delivery_lead'),
                        array['C2','C4'], 'A quality ending issued with no review record behind it.') $$,
                   '%STANDING.STANDALONE_REASON_BANNED%',
                   'standing.staffing_ending_reason_actions_seeded: ENG-END/quality is refused with no evidence, enforced by the reason code not by is_c4 (14 section 4.13)');

-- ---------------------------------------------------------------------------------------
-- 3. The refusals that ARE the controls. Each is a row flag doing its job, not an accident.
-- ---------------------------------------------------------------------------------------
-- `allowed_actor_kinds` on the three machine-only actions: 11 section 9.1 gives the vendor result and the expiry
-- job no human path, and a person cannot stand in for either.
select throws_like($$ select pg_temp.dr('profile', 'IDV/pass', 'IDV/vendor_checks_passed', 'identity_verification',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['verification_officer']), 'role', 'verification_officer'),
                        array['C15'], 'A person recorded the vendor result by hand.') $$,
                   '%STANDING.ACTOR_KIND_NOT_ALLOWED%',
                   'standing.profile_decision_actions_seeded: IDV/pass is refused to a staff actor; the manual path is IDV/manual_pass (11 section 3.4)');
select throws_like($$ select pg_temp.dr('profile', 'CRED/expire', 'CRED/expiry_date_passed', 'credential',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['verification_officer']), 'role', 'verification_officer'),
                        array['C16'], 'A person expired the credential by hand.') $$,
                   '%STANDING.ACTOR_KIND_NOT_ALLOWED%',
                   'standing.profile_decision_actions_seeded: CRED/expire is refused to a staff actor: expiry is a factual rule (11 section 3.3)');
select throws_like($$ select pg_temp.dr('staffing', 'ENG-END/engagement_complete', 'ENG-END/engagement_complete', 'placement',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['delivery_lead']), 'role', 'delivery_lead'),
                        array['C2'], 'A person issued the planned-end notice by hand.') $$,
                   '%STANDING.ACTOR_KIND_NOT_ALLOWED%',
                   'standing.staffing_ending_reason_actions_seeded: ENG-END/engagement_complete is refused to a staff actor (14 section 9.1)');

-- `requires_second_approver` on the two referrals 11 gives a second person.
select throws_like($$ select pg_temp.dr('profile', 'CRED/refer_forgery', 'CRED/suspected_forgery', 'credential',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['ts_lead']), 'role', 'ts_lead'),
                        array['C4','C16'], 'Referred with nobody else named.') $$,
                   '%STANDING.SECOND_APPROVER_REQUIRED%',
                   'standing.profile_decision_actions_seeded: CRED/refer_forgery is refused without its second approver (11 section 9.1)');
select throws_like($$ select pg_temp.dr('profile', 'IDV/refer_ts', 'IDV/suspected_impersonation', 'identity_verification',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['verification_officer']), 'role', 'verification_officer'),
                        array['C4'], 'Referred with nobody else named.') $$,
                   '%STANDING.SECOND_APPROVER_REQUIRED%',
                   'standing.profile_decision_actions_seeded: IDV/refer_ts is refused without its second approver (11 section 3.4)');

-- X6: an adverse ending from a job with no human approval behind it. This is why `is_adverse` is true on the
-- three endings that take work away — the flag, not the command, is what makes the rule hold in the kernel.
select throws_like($$ select pg_temp.dr('staffing', 'ENG-END/client_scope_reduced', 'ENG-END/client_scope_reduced', 'ending_notice',
                        jsonb_build_object('kind', 'system', 'systemJob', 'staffing.run_ending_notice_batches'),
                        array['C2'], 'A job ended the placement with no approved batch behind it.') $$,
                   '%STANDING.AUTOMATED_ACTOR_NOT_ALLOWED%',
                   'standing.staffing_ending_reason_actions_seeded: ENG-END/client_scope_reduced is refused to a job with no authorising human DR (X6)');

-- `default_commitments` must be a SUBSET of what the command passes (18 section 4.1 step 2): a command may add a
-- commitment, never drop one.
select throws_like($$ select pg_temp.dr('profile', 'CRED/verify', 'CRED/verified_primary_record', 'credential',
                        jsonb_build_object('kind', 'system', 'systemJob', 'profile.check_credentials'),
                        array['C16'], 'The registry returned an exact match, with C11 dropped.') $$,
                   '%STANDING.COMMITMENTS_REMOVED%',
                   'standing.profile_decision_actions_seeded: CRED/verify cannot drop C11 from its commitments');
select throws_like($$ select pg_temp.dr('profile', 'IDV/manual_pass', 'IDV/manual_review_passed', 'identity_verification',
                        jsonb_build_object('kind', 'staff', 'userId', tests.make_staff(array['verification_officer']), 'role', 'verification_officer'),
                        array['C4'], 'Passed, with C15 dropped.') $$,
                   '%STANDING.COMMITMENTS_REMOVED%',
                   'standing.profile_decision_actions_seeded: IDV/manual_pass cannot drop C15 from its commitments');

select finish();
rollback;
