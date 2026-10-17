-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; reason codes are added by
--              publishing the NEXT taxonomy version (standing.seed_reason_codes), never by editing a published one.
--
-- Module 11's ELEVEN decision actions and THIRTEEN reason codes, from 11 §3.3 (credential status table), §3.4
-- (identity verification status table), §3.6 (background check) and §9.1 (the command table), following `35` R-112
-- ("each later module seeds its own actions in its own reference migration") and the shape of
-- `20261016170000`–`20261016170200`.
--
-- WHAT WAS BLOCKED. `standing.decision_records.action` carries a foreign key to
-- `standing.decision_action_types`, and `standing.record_decision` refuses an action the catalogue does not hold
-- with `STANDING.UNKNOWN_ACTION`. Not one of these eleven was catalogued, and no consequential command may write
-- without its Decision Record, so the WHOLE of module 11's verification surface could not complete:
--
--   * identity verification, every path -- `ApplyIdentityVerificationResult` (the vendor webhook) could not record
--     a pass, so a practitioner who verified successfully stayed `processing` for ever; `DecideManualIdentityReview`
--     could neither pass, request a further check, nor refer a suspected impersonation to Trust & Safety;
--     `ApplyLegalNameChange` could not record a verified name change by either route.
--   * credential verification, every outcome -- `RecordCredentialVerification` could not record `verified`,
--     `needs_attention` or `unverifiable`; `ApproveForgeryReferral` could not record the two-person forgery
--     referral; the `profile.expire_credentials` job could not expire a lapsed licence.
--   * background checks -- `DecideBackgroundCheckReview` could not record a clear result.
--
-- Identity verification is a required application step (12 §4.2), so this also sat under the application path.
-- Measured on a database built from all 144 migrations: `select count(*) from standing.decision_action_types
-- where action like 'IDV/%' or action like 'CRED/%' or action like 'BGC/%'` returns 0, and
-- `select count(*) from standing.reason_codes where family in ('IDV','CRED','BGC')` returns 0 — the three FAMILIES
-- are registered, so nothing but the rows themselves was missing.
--
-- WHY THE MODULE-GRAPH CHECK REPORTED ONLY EIGHT. `tooling/arch` check 12 reads `action: 'FAMILY/verb'` literals,
-- and three of these are not literals: `CRED/verify`, `CRED/request_info` and `CRED/unverifiable` are returned by
-- `profile.decisionActionFor(result)` (`modules/profile/src/domain/credentials.ts`) and reach `recordDecision` as a
-- bare identifier, which `templatedDecisionActions()` reports as unreadable rather than naming. The backlog in
-- `tooling/arch/src/generate/decision-actions.ts` therefore listed 8 of the 11. All eleven are catalogued here and
-- the backlog entries are deleted in the same commit.
--
-- WHERE EACH COLUMN COMES FROM (11 unless stated; 18 §2.2 defines each flag):
--
--   * `allowed_families` is the family of the reason code each command actually passes, which is the first half of
--     the action in every case: `CRED`, `IDV`, `BGC` (`modules/profile/src/domain/credentials.ts`
--     `PROFILE_REASON_CODES`). [decided in build] 11 §3.3 row 1 and §9.1 both describe the credential family in
--     prose as `CRED-VERIFY`; no such family exists in the taxonomy (`standing.reason_code_families` holds `CRED`,
--     not `CRED-VERIFY`) and every code the command passes is `CRED/...`, so `CRED` is what is registered and the
--     prose is the thing to correct. Reported rather than papered over: if Legal means a separate `CRED-VERIFY`
--     family, it needs a family row and the command's codes need to move to it.
--
--   * `default_commitments` must be a SUBSET of what the command passes (`v_required <@ v_commitments`, else
--     `STANDING.COMMITMENTS_REMOVED`), so each row carries exactly what its own call site passes:
--       CRED/verify          {C16,C11}  `verified` and `verified_with_note` both pass ['C16','C11']
--       CRED/request_info    {C16}      `needs_attention` passes ['C16']
--       CRED/unverifiable    {C16,C4}   passes ['C16','C4']
--       CRED/expire          {C16}      the job passes ['C16']
--       CRED/refer_forgery   {C4,C16}   both approve and reject paths pass ['C4','C16']
--       IDV/pass             {C15}      IDV/manual_pass {C4,C15}   IDV/request_check {C4}   IDV/refer_ts {C4}
--       IDV/name_change      {C15}      both the system path (inside the IDV pass) and the staff command
--       BGC/clear            {C4}
--
--   * `allowed_actor_kinds` follows 11 §9.1's actor column exactly:
--       {system,staff}  CRED/verify, CRED/request_info -- "system (exact `registry_api` match), staff
--                       `verification_officer`"; and IDV/name_change -- "system (on IDV pass with matching name),
--                       staff (manual)".
--       {system}        IDV/pass -- `ApplyIdentityVerificationResult` is the vendor ACL, no human path exists;
--                       CRED/expire -- "system (`profile.expire_credentials`)", a factual rule with a rule version.
--       {staff}         CRED/unverifiable (§3.3: "Staff actor `credentials:decide`"), CRED/refer_forgery,
--                       IDV/manual_pass, IDV/request_check, IDV/refer_ts, BGC/clear.
--
--   * `is_adverse` is true for the three decisions that go against the practitioner and need a route to contest:
--     `CRED/unverifiable` (a claimed credential is refused), `CRED/refer_forgery` (§3.3: 25 opens a case) and
--     `IDV/refer_ts` (§3.4: "practitioner sees 'under review' until 18 opens an account review with reasons").
--     False for the rest: `CRED/verify`, `IDV/pass`, `IDV/manual_pass`, `IDV/name_change` and `BGC/clear` are
--     positive outcomes; `CRED/request_info` and `IDV/request_check` ask the practitioner for something and are
--     fixable by them; and `CRED/expire` is a date passing, which §3.3 says is "never framed as an account
--     review (D-42)".
--
--   * `requires_second_approver` is true for exactly the two the documents give a second person:
--     `CRED/refer_forgery` (§9.1 `ApproveForgeryReferral`: "approver ≠ proposer", and the command passes
--     `secondApproverUserId`) and `IDV/refer_ts` (§3.4: "Staff + second approver (impersonation suspicion is a C4
--     path)", and the command passes `secondApproverUserId` and refuses `PROFILE.SAME_APPROVER` itself).
--
--   * `requires_field_qualification` is false for all eleven. §9.1 says "field scope `credentials:decide` covers
--     `field_id`", but no profile command passes `actorFieldId` to `recordDecision`, and a true flag refuses the
--     command outright. The scope the commands do enforce is the permission (`staffCan(… 'credentials:decide')`,
--     `'identity_checks:decide'`), checked before the write.
--
--   * `requires_snapshot` is false for all eleven: no section of 11 asks for a practitioner snapshot on any of
--     these, unlike 15 §3.7 which does.
--
--   * `min_reasoning_chars` is the floor each command already enforces, so the database never refuses reasoning a
--     command accepted (the rule `20261010500000` set for labs). Every profile command types `reasoning` as
--     `z.string().trim().min(1).max(4000)`, so 1 for all eleven. The two system actions compose their own
--     sentence (`IDV/pass`, `CRED/expire`) and are over the floor by construction.
--
-- [decided in build] `is_c4` is FALSE for all eleven, including the four whose commands pass C4 in
-- `commitments` (`CRED/unverifiable`, `CRED/refer_forgery`, `IDV/manual_pass`, `IDV/request_check`, `IDV/refer_ts`,
-- `BGC/clear`). `standing.record_decision` treats `is_c4` as TWO demands, not one: at least one evidence citation
-- (`STANDING.EVIDENCE_REQUIRED`) AND a review route (`if v_action.is_c4 and v_route_type is null then
-- STANDING.REVIEW_ROUTE_REQUIRED`, `20261008800100` line 1325). Only `CRED/refer_forgery` cites evidence, and NOT
-- ONE of the eleven passes `reviewRoute`. A true flag would therefore refuse the very commands this migration
-- exists to unblock, trading one silent failure for another. The gap is reported rather than guessed: 11's C4
-- actions need their review route decided and passed — `CRED/refer_forgery` and `IDV/refer_ts` route to 25 and
-- then to 18's account review (§3.3, §3.4), which is the route to name — and `is_c4` flipped true in a later
-- reference migration once the commands carry it. The same shape `20261016170000` recorded for 14's
-- `ENG-END/quality`.
--
-- [decided in build] `is_c10` is false for all eleven: none passes a challenge or appeal route, and 18 §4.1 step 2
-- makes `is_c10` demand one. Where a practitioner contests one of the three adverse outcomes, the route is 18's
-- account review and appeal on the review, not a challenge on the profile decision.
--
-- RLS: unchanged. Both tables keep the policies their own migrations set; this migration adds reference rows and
-- creates no object.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('CRED/verify',        'profile', '{CRED}', false, false, false, false, false, false, 1, '{C16,C11}', '{system,staff}'),
  ('CRED/request_info',  'profile', '{CRED}', false, false, false, false, false, false, 1, '{C16}',     '{system,staff}'),
  ('CRED/unverifiable',  'profile', '{CRED}', false, false, true,  false, false, false, 1, '{C16,C4}',  '{staff}'),
  ('CRED/expire',        'profile', '{CRED}', false, false, false, false, false, false, 1, '{C16}',     '{system}'),
  ('CRED/refer_forgery', 'profile', '{CRED}', false, false, true,  true,  false, false, 1, '{C4,C16}',  '{staff}'),
  ('IDV/pass',           'profile', '{IDV}',  false, false, false, false, false, false, 1, '{C15}',     '{system}'),
  ('IDV/manual_pass',    'profile', '{IDV}',  false, false, false, false, false, false, 1, '{C4,C15}',  '{staff}'),
  ('IDV/request_check',  'profile', '{IDV}',  false, false, false, false, false, false, 1, '{C4}',      '{staff}'),
  ('IDV/refer_ts',       'profile', '{IDV}',  false, false, true,  true,  false, false, 1, '{C4}',      '{staff}'),
  ('IDV/name_change',    'profile', '{IDV}',  false, false, false, false, false, false, 1, '{C15}',     '{system,staff}'),
  ('BGC/clear',          'profile', '{BGC}',  false, false, false, false, false, false, 1, '{C4}',      '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  min_reasoning_chars = excluded.min_reasoning_chars,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- The thirteen reason codes. A published taxonomy version is frozen (18 §2.2, `reason_codes__freeze`), so the codes
-- go through `standing.seed_reason_codes`, which copies the published version into a new one, adds the codes and
-- publishes that. It returns 0 and changes nothing when every code is already present, so this is idempotent.
--
-- The code names are NOT invented here: they are the literals `modules/profile/src/domain/credentials.ts` already
-- passes as `reasonCode`, which the module recorded as "[decided in build: no document names the sub-codes; 18 must
-- seed them in a published reason-code version before go-live (11 open question 2)]". This migration is that
-- seeding. Wording stays Legal's until the taxonomy is published for them (18 §3.7, `35` R-112), so each row
-- carries a label KEY and a description of what the code means, not practitioner-facing prose.
--
-- `practitioner_label_key` is set for all thirteen: every one of these outcomes is shown to the practitioner on
-- E-06 (identity), E-07 (credentials) or the background-check step, so every one needs a practitioner-facing label.
-- None sets `allowed_scopes`, so none needs an `in_flight_policy`, and none sets a minimum evidence count — the
-- one action that cites evidence (`CRED/refer_forgery`) does so because its command always attaches the referral's
-- evidence item, not because the code demands it.
select standing.seed_reason_codes(
  'Module 11 (profile) reason codes: the CRED, IDV and BGC codes the credential-verification desk, the identity '
  'verification path and the background-check review already cite (11 sections 3.3, 3.4, 3.6, 9.1; C4, C11, C15, '
  'C16). Code names are the literals the module passes; labels decided in build for Legal review (11 open question 2).',
  jsonb_build_array(
    jsonb_build_object(
      'family', 'CRED', 'code', 'verified_primary_record',
      'practitioner_label_key', 'standing.reason.CRED.verified_primary_record',
      'description', 'A credential was verified against the issuing registry or another primary source (11 section 3.3).',
      'default_commitments', jsonb_build_array('C16', 'C11')),
    jsonb_build_object(
      'family', 'CRED', 'code', 'verified_with_note',
      'practitioner_label_key', 'standing.reason.CRED.verified_with_note',
      'description', 'A credential was verified, with a note recorded alongside the result (11 section 3.3).',
      'default_commitments', jsonb_build_array('C16', 'C11')),
    jsonb_build_object(
      'family', 'CRED', 'code', 'information_needed',
      'practitioner_label_key', 'standing.reason.CRED.information_needed',
      'description', 'A credential check needs something from the practitioner before it can continue; the clock pauses (11 section 3.3).',
      'default_commitments', jsonb_build_array('C16')),
    jsonb_build_object(
      'family', 'CRED', 'code', 'not_verifiable',
      'practitioner_label_key', 'standing.reason.CRED.not_verifiable',
      'description', 'A credential could not be verified by any available source, with a record of what was tried (11 section 3.3).',
      'default_commitments', jsonb_build_array('C16', 'C4')),
    jsonb_build_object(
      'family', 'CRED', 'code', 'expiry_date_passed',
      'practitioner_label_key', 'standing.reason.CRED.expiry_date_passed',
      'description', 'A verified credential reached its expiry date and moved to expired (11 section 3.3, D-42: never framed as an account review).',
      'default_commitments', jsonb_build_array('C16')),
    jsonb_build_object(
      'family', 'CRED', 'code', 'lapsed_at_registry',
      'practitioner_label_key', 'standing.reason.CRED.lapsed_at_registry',
      'description', 'The issuing registry reported a credential as lapsed, so it moved to expired (11 section 3.3).',
      'default_commitments', jsonb_build_array('C16')),
    jsonb_build_object(
      'family', 'CRED', 'code', 'suspected_forgery',
      'practitioner_label_key', 'standing.reason.CRED.suspected_forgery',
      'description', 'A credential was referred to Trust and Safety on suspicion of forgery, by two people (11 section 3.3).',
      'default_commitments', jsonb_build_array('C4', 'C16')),
    jsonb_build_object(
      'family', 'IDV', 'code', 'vendor_checks_passed',
      'practitioner_label_key', 'standing.reason.IDV.vendor_checks_passed',
      'description', 'The identity provider passed the document, liveness and face checks and the name matched the profile (11 section 3.4).',
      'default_commitments', jsonb_build_array('C15')),
    jsonb_build_object(
      'family', 'IDV', 'code', 'manual_review_passed',
      'practitioner_label_key', 'standing.reason.IDV.manual_review_passed',
      'description', 'A person reviewed an identity check and passed it (11 section 3.4).',
      'default_commitments', jsonb_build_array('C4', 'C15')),
    jsonb_build_object(
      'family', 'IDV', 'code', 'further_check_requested',
      'practitioner_label_key', 'standing.reason.IDV.further_check_requested',
      'description', 'One further named identity check was asked for before the review can be decided (11 section 3.4).',
      'default_commitments', jsonb_build_array('C4')),
    jsonb_build_object(
      'family', 'IDV', 'code', 'suspected_impersonation',
      'practitioner_label_key', 'standing.reason.IDV.suspected_impersonation',
      'description', 'An identity check was referred to Trust and Safety on suspicion of impersonation, by two people (11 section 3.4).',
      'default_commitments', jsonb_build_array('C4')),
    jsonb_build_object(
      'family', 'IDV', 'code', 'legal_name_change_verified',
      'practitioner_label_key', 'standing.reason.IDV.legal_name_change_verified',
      'description', 'A legal name change was accepted because a new identity verification matched the requested name (11 section 3.4).',
      'default_commitments', jsonb_build_array('C15')),
    jsonb_build_object(
      'family', 'BGC', 'code', 'report_reviewed_clear',
      'practitioner_label_key', 'standing.reason.BGC.report_reviewed_clear',
      'description', 'A background check report was reviewed by a person and found clear (11 section 3.6).',
      'default_commitments', jsonb_build_array('C4'))
  )
);
