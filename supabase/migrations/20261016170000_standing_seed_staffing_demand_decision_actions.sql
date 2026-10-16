-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; reason codes are added by
--              publishing the NEXT taxonomy version (standing.seed_reason_codes), never by editing a published one.
--
-- The second half of module 14's actions in 18's action catalogue. `20261016150200` seeded 14's supply side (the
-- INTAKE and PANEL vocabulary) and listed, deliberately and by name, the demand/placement side it would not seed
-- without a C2/C4 judgement: this migration is that judgement, taken from 14's own state-transition and command
-- tables rather than by analogy. `35` R-112 settles who does it -- "each later module seeds its own actions in its
-- own reference migration" -- and 14 §11 Q-2 names exactly these families (`PLACEMENT/*`, `MATCH-POLICY/publish`,
-- `SIGN/engagement_document`, `REFERRAL/*`, and the `ENG-END/*` additions).
--
-- Why it is a closed door and not a missing row: `standing._record_decision` resolves the action first and raises
-- `STANDING.UNKNOWN_ACTION` when there is none, and `standing.decision_records.action` carries a foreign key to
-- this table, so a DR for an unlisted action cannot be written at all. Every one of these is recorded by a
-- `consequential` command in 14 §5.1, so not one of them could complete. Measured on a clean 141-migration
-- database: all twelve answered `STANDING.UNKNOWN_ACTION`, which is the whole offer→signature→placement path
-- (E-17 → E-18 → E-20), every rate raise and extension, the engagement wind-down's amendment, withdrawal,
-- practitioner agreement, batch approval and hours reduction, both referral outcomes, and the publication of the
-- matching method (A-08, E-16, M-06).
--
-- WHERE EACH COLUMN COMES FROM (14 unless stated; 18 §2.2 defines each flag):
--   `ENG-END/amend`                 14 §3.13 `issued → issued` AmendEndingNotice, §5.1 AmendEndingNotice.
--   `ENG-END/approve_batch`         14 §3.12 `draft → approved` / `pending_approval → approved`, §4.10 items 2-3,
--                                   §5.1 IssueEndingNotices and ApproveEndingNotices.
--   `ENG-END/hours_reduced`         14 §3.10 `active → active` ReducePlacementHours, §4.9, §5.1.
--   `ENG-END/practitioner_agreement` 14 §3.13 `issued → withdrawn` and §3.10 `ending → active`, both of which
--                                   require "the practitioner's recorded agreement (`practitioner_agreement_dr_id`,
--                                   `35` R-060)"; §4.10 item 10. The DR itself is the agreement, so the action is
--                                   the practitioner's own (E-40 "Keep my engagement"). 14 §11 Q-2 does not name
--                                   this code -- it predates R-060 -- so the name follows the column R-060 created.
--   `ENG-END/withdraw`              14 §3.13 `issued → withdrawn`, §5.1 WithdrawEndingNotice.
--   `MATCH-POLICY/publish`          14 §3.6 `draft → published`, §5.1 PublishMatchingPolicy.
--   `PLACEMENT/extend`              14 §4.11, §5.1 ExtendPlacement.
--   `PLACEMENT/rate_raise`          14 §3.10 `active → active` RaisePlacementRate, §4.9, §5.1.
--   `PLACEMENT/start`               14 §3.10 `— → onboarding` StartPlacement, §4.7, §5.1.
--   `REFERRAL/disqualify`           14 §3.15 `any open → not_eligible`, §4.12, §5.1 DisqualifyReferral (v1).
--   `REFERRAL/qualify`              14 §3.15 `started → qualified`, §4.12, §5.1 QualifyReferral (v1).
--   `SIGN/engagement_document`      14 §4.7 (the sequence records `SIGN-engagement_document` per document),
--                                   §5.1 SignEngagementDocuments.
--
-- `default_commitments` is exactly what each command passes to `recordDecision`, because `record_decision` requires
-- the action's and the reason code's commitments to be a SUBSET of the command's (`v_required <@ v_commitments`,
-- else `STANDING.COMMITMENTS_REMOVED`); each set is also the one 14 §5.1 and §1.3 name for that command.
--
-- `allowed_actor_kinds` follows the actors 14 §5.1 names, narrowed to the actors that actually reach the DR:
--   * `ENG-END/hours_reduced` is `{staff,system}`: ReducePlacementHours records it under the `finance_approver`,
--     and the per-notice issuing pass (`_endings.ts issueOne`) records it again -- reachable from the system job
--     `staffing.issue_ending_notices` (14 §7, `35` R-134) when a notice was blocked and retried.
--   * `PLACEMENT/rate_raise` is `{staff,system}`: "system (engagement raise); finance_approver + delivery_lead
--     (individual)" (§5.1).
--   * `PLACEMENT/start` is `{practitioner,system}`: §5.1 names the actor `system`, and §4.7 starts the placement
--     "in the same transaction" as the last practitioner signature, so the practitioner is the actor on that path.
--   * `ENG-END/practitioner_agreement` is `{practitioner}` and `REFERRAL/qualify` `{system}` (§3.15 "QualifyReferral
--     (system)"); the rest are staff decisions on A-08 or A-10.
--
-- [decided in build], because 14 tabulates the DR per transition but not these flag columns:
--   * `is_adverse` is true for exactly two: `ENG-END/hours_reduced` and `REFERRAL/disqualify`.
--     - `hours_reduced` is a partial ending: above `C2.hours_reduction_threshold_bps` the practitioner loses
--       contracted hours and is owed wind-down on them (§3.10 guard, §4.9, D-03), which is adverse under 18 §2.2.
--       The flag's effect is exactly what 14 wants: a `system` actor may record it only with
--       `authorised_by_dr_id` pointing at a human DR (X6), and `issueOne` already passes the batch's approval DR.
--     - `disqualify` denies a referral bonus and its reason is shown to the referrer (§3.15, §4.12: "only a human
--       `DisqualifyReferral` with a reason denies a bonus"), so the flag is what makes "human only" true in the
--       kernel rather than only in the command.
--     Every other row is favourable or neutral and false, with the reason from the document: an amendment may only
--     extend `end_on` or raise the amount (§3.13 guard, C2); a withdrawal returns the placement to `active`
--     (§3.10); the practitioner agreement is the practitioner's own act; a rate raise can only go up (C3 Rate
--     Lock); an extension moves the end date later only (§4.11); a start, a signature and a qualified referral all
--     give the practitioner something. `MATCH-POLICY/publish` has no practitioner subject at all.
--     Note what is NOT here: the adverse, C4-bearing ending decision is the per-notice `ENG-END/<reason code>` DR
--     of §3.13, which carries the evidence and opens the account review (§4.10 item 4). Those actions are not in
--     this migration -- see "STILL UNCATALOGUED" below.
--   * `is_c4` is false throughout. 14 §1.3 maps C4 to one control only: "`ENG-END/quality` endings must reference
--     evidence and open an account review through the 18 kernel in the same transaction". `is_c4` makes the kernel
--     demand ≥ 1 evidence citation and a review route on the DR itself (18 §4.1 step 2); none of these twelve
--     carries either, and `ENG-END/approve_batch` on a quality batch passes no evidence because §4.10 item 4 puts
--     the evidence and the review on the notice, not on the batch approval. A true flag here would refuse quality
--     endings outright, which is the opposite of the C4 control.
--   * `is_c10` is false throughout: it makes the kernel demand a `challenge`/`appeal` review route (18 §2.2), none
--     of these decisions is a scored assessment of a person, and none carries C10 in its commitments.
--   * `requires_second_approver` is true for `MATCH-POLICY/publish` only. 14 §3.6's guard is unconditional ("two
--     approvers", publisher `data_owner` ≠ approver `supply_ops` with `matching:approve`) and the command's input
--     always carries `secondApproverId`, so the catalogue can enforce it. The other two-person rules in 14 are
--     CONDITIONAL, and an unconditional flag would refuse the unconditional path:
--     - `ENG-END/approve_batch`: Ops §0.5 scopes the rule to `engagement.end_early` -- "`staffing.IssueEndingNotices`
--       (early)" (25 §4.12) -- and 14 §4.10 item 2 lists the three conditions (any shortfall, a quality reason, or
--       a batch total ≥ `staffing.wind_down_finance_threshold_minor`). `ending_notice_batches.requires_second_approver`
--       holds the answer per batch, and `IssueEndingNotices` records this DR with no approver exactly when the
--       answer is false. Same shape as `INTAKE/set` in `20261016150200` and labs' `STD-CHANGE/initial`.
--     - `ENG-END/hours_reduced`: two people (§5.1 "delivery_lead + finance_approver"), enforced in
--       `ReducePlacementHours` (`proposedByUserId` ≠ actor and holds `endings:write`), but the second DR of the same
--       command -- the per-notice issue inside `issueOne` -- has no approver to pass, so a true flag would refuse
--       every hours reduction at its second step.
--     - `PLACEMENT/rate_raise`: "individual raise is two-person" (§5.1), and the system engagement-wide raise from
--       `labs.engagement.rate_raised` has no second person by design (§4.9); the command passes an approver only on
--       the individual path.
--   * `requires_field_qualification` is false throughout. The one field gate 14 names is conditional too: Ops §0.5
--     gives `engagement.end_early` "no (yes when reason is quality)" (25 §4.12) and §4.10 item 4 asks for "a
--     `qa_lead` with the field qualification". `ApproveEndingNotices` enforces the `qa_lead` ROLE for a quality
--     batch; the catalogue flag is unconditional and no staffing command passes `actorFieldId` at all, so a true
--     flag would refuse every ending-notice approval. (That the field QUALIFICATION, as opposed to the role, is
--     checked nowhere is a separate gap and is reported, not patched here.)
--   * `requires_snapshot` is false throughout. 18 §2.2 reads it as "practitioner is notified", and 14 §3.13 does say
--     the per-notice issue DR carries a "practitioner snapshot". But `modules/staffing/src/commands/_shared.ts`
--     `DrInput` -- the wrapper every staffing command records through -- has no `snapshot` field, so no staffing
--     command passes one even though the kernel accepts it, and 18 §4.1 step 1's `comms.PreviewTemplate` render is
--     not called before the transaction. 14 notifies the practitioner through the notice itself
--     (`staffing.ending_notices.template_version_id`) and `staffing.placement.ending_notice_issued` → 22 (S-26,
--     E-40), the same shape labs recorded for `20261010500000`. A true flag would refuse every one of these
--     commands. Wiring the snapshot through `decide()` is the real fix; it is reported, and this row then changes
--     by a later reference migration.
--   * `min_reasoning_chars` is the floor each command already enforces on its own `reasoning` input, so the
--     database never refuses reasoning a command accepted (the catalogue default of 40 would) -- the rule
--     `20261010500000` set for labs. 20 for the five ending actions and `REFERRAL/disqualify`; 1 for
--     `MATCH-POLICY/publish`, `PLACEMENT/extend` and `PLACEMENT/rate_raise`, whose inputs are `min(1)`; 40 (the
--     default) for the four whose reasoning is a fixed sentence in code, every one of which is over 40 characters.
--     That three commands accept a one-character reason for a C17/C20/C3 decision is a code-side weakness, not a
--     catalogue one, and is reported rather than papered over here.
--
-- STILL UNCATALOGUED, reported rather than guessed: the per-notice ending actions of 14 §3.13,
-- `ENG-END/<reason code>` -- `quality`, `client_scope_reduced`, `client_paused`, `engagement_complete`,
-- `practitioner_request`. They are built from the notice's reason code at run time
-- (`_endings.ts` ``action: `ENG-END/${…}` `` and `_direct-ending.ts` `action: d.reasonCode`), so check 12's
-- literal reader cannot see them and they are on no backlog. `ENG-END/quality` is the one C4 adverse action in 14
-- (§1.3, §4.10 item 4) and needs its evidence minimum, review route and snapshot decided together; the other four
-- are the ordinary C2 notice. All five stay refused today.
--
-- RLS: unchanged. Both tables keep the policies their own migrations set; this migration adds reference rows and
-- creates no object.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('ENG-END/amend',                  'staffing', '{ENG-END}',      false, false, false, false, false, false, 20, '{C2}',      '{staff}'),
  ('ENG-END/approve_batch',          'staffing', '{ENG-END}',      false, false, false, false, false, false, 20, '{C2}',      '{staff}'),
  ('ENG-END/hours_reduced',          'staffing', '{ENG-END}',      false, false, true,  false, false, false, 20, '{C2}',      '{staff,system}'),
  ('ENG-END/practitioner_agreement', 'staffing', '{ENG-END}',      false, false, false, false, false, false, 40, '{C2}',      '{practitioner}'),
  ('ENG-END/withdraw',               'staffing', '{ENG-END}',      false, false, false, false, false, false, 20, '{C2}',      '{staff}'),
  ('MATCH-POLICY/publish',           'staffing', '{MATCH-POLICY}', false, false, false, true,  false, false,  1, '{C17,C20}', '{staff}'),
  ('PLACEMENT/extend',               'staffing', '{PLACEMENT}',    false, false, false, false, false, false,  1, '{C2}',      '{staff}'),
  ('PLACEMENT/rate_raise',           'staffing', '{PLACEMENT}',    false, false, false, false, false, false,  1, '{C3}',      '{staff,system}'),
  ('PLACEMENT/start',                'staffing', '{PLACEMENT}',    false, false, false, false, false, false, 40, '{C3,C19}',  '{practitioner,system}'),
  ('REFERRAL/disqualify',            'staffing', '{REFERRAL}',     false, false, true,  false, false, false, 20, '{C7}',      '{staff}'),
  ('REFERRAL/qualify',               'staffing', '{REFERRAL}',     false, false, false, false, false, false, 40, '{C7}',      '{system}'),
  ('SIGN/engagement_document',       'staffing', '{SIGN}',         false, false, false, false, false, false, 40, '{C19}',     '{practitioner}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  min_reasoning_chars = excluded.min_reasoning_chars,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- The reason codes these actions record under. Taxonomy version 1 is `published` as of `20261010590000` and a
-- published version is frozen (18 §2.2, `reason_codes__freeze`), so the codes go through
-- `standing.seed_reason_codes`: it copies the published version into a new one, adds the codes and publishes that
-- -- the same shape `DraftReasonCodeVersion` + `PublishReasonCodeVersion` produce at run time. It returns 0 and
-- changes nothing when every code is already present, so this migration is idempotent.
--
-- The five `ENG-END` codes these actions carry (`client_scope_reduced`, `client_paused`, `engagement_complete`,
-- `quality`, `practitioner_request`) are already in the taxonomy from
-- `20261008200200_standing_seed_reason_codes_and_actions.sql` (Ops §0.6), so the ending actions need no new code;
-- each ending command passes the NOTICE's reason code, not a code of its own.
--
-- Code names: 14 §11 Q-2 names the families but no code inside them, and `decide()`
-- (`modules/staffing/src/commands/_shared.ts`) sends `reasonCode: d.reasonCode ?? d.action`, so each code is the
-- second half of the action it belongs to -- which is also what the commands already send. The three
-- `REFERRAL/*` disqualification codes are the exception and are not decided here either: 14 §3.15 names them
-- verbatim ("`REFERRAL/self_referral`, `REFERRAL/spam`, `REFERRAL/outside_window`"), the same three
-- `ck_referrals__not_eligible_reason_code` already constrains and `DISQUALIFY_REASON_CODES` already offers.
--
-- `practitioner_label_key` follows the family, as `20261016150200` did: `standing.reason_code_families` carries a
-- key for `PLACEMENT`, `REFERRAL` and `SIGN` and NULL for `MATCH-POLICY` (a staff decision on A-08, with the
-- public method summary published through 23 instead). Keys only -- the practitioner wording stays Legal's until
-- the taxonomy is published for them (18 §3.7, `35` R-112).
--
-- No code requires evidence and none sets `allowed_scopes`, so none needs an `in_flight_policy`: none of these is
-- an adverse finding about a person's work (the two adverse ACTIONS above are a contractual hours change and a
-- bonus condition, and 14 §3.15 says a disqualification "never affects the invitee's application or anyone's
-- Standing"). Each code's `default_commitments` matches its action's, for the subset rule above.
select standing.seed_reason_codes(
  'Module 14 (staffing) demand-side reason codes: MATCH-POLICY/publish, PLACEMENT/start, PLACEMENT/rate_raise, PLACEMENT/extend, SIGN/engagement_document, REFERRAL/qualify and the three REFERRAL disqualification codes 14 section 3.15 names (14 sections 3.6, 3.10, 3.13, 3.15, 4.7, 4.9, 4.11, 4.12, 5.1; 35 R-112, resolving 14 Q-2 for the demand half). The ENG-END actions seeded alongside carry the notice''s own Ops section 0.6 reason code and need none. Code names and labels decided in build for Legal review.',
  jsonb_build_array(
    jsonb_build_object(
      'family', 'MATCH-POLICY', 'code', 'publish',
      'description', 'A matching policy version was published by two people: allow-listed gates and tiers only, with the public method summary published (14 section 3.6).',
      'default_commitments', jsonb_build_array('C17', 'C20')),
    jsonb_build_object(
      'family', 'PLACEMENT', 'code', 'start',
      'practitioner_label_key', 'standing.reason.PLACEMENT.start',
      'description', 'Every engagement document is signed, so the placement starts and the accepted rate is locked (Rate Lock, 14 section 4.7).',
      'default_commitments', jsonb_build_array('C3', 'C19')),
    jsonb_build_object(
      'family', 'PLACEMENT', 'code', 'rate_raise',
      'practitioner_label_key', 'standing.reason.PLACEMENT.rate_raise',
      'description', 'The locked rate was raised; a rate never falls within a placement (14 section 4.9).',
      'default_commitments', jsonb_build_array('C3')),
    jsonb_build_object(
      'family', 'PLACEMENT', 'code', 'extend',
      'practitioner_label_key', 'standing.reason.PLACEMENT.extend',
      'description', 'The planned end date of the placement moved later; it is never moved earlier (14 section 4.11).',
      'default_commitments', jsonb_build_array('C2')),
    jsonb_build_object(
      'family', 'SIGN', 'code', 'engagement_document',
      'practitioner_label_key', 'standing.reason.SIGN.engagement_document',
      'description', 'A typed signature over the exact rendered engagement document and the accepted terms hash (14 section 4.7, C19 Plain Contract).',
      'default_commitments', jsonb_build_array('C19')),
    jsonb_build_object(
      'family', 'REFERRAL', 'code', 'qualify',
      'practitioner_label_key', 'standing.reason.REFERRAL.qualify',
      'description', 'The invitee met the published bonus condition, so the referral qualifies (14 section 3.15).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'REFERRAL', 'code', 'self_referral',
      'practitioner_label_key', 'standing.reason.REFERRAL.self_referral',
      'description', 'A human found the referrer and the invitee to be the same person; detection signals are only signals (14 section 3.15).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'REFERRAL', 'code', 'spam',
      'practitioner_label_key', 'standing.reason.REFERRAL.spam',
      'description', 'The referral came from unsolicited bulk invitations (14 section 3.15).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'REFERRAL', 'code', 'outside_window',
      'practitioner_label_key', 'standing.reason.REFERRAL.outside_window',
      'description', 'The invitee signed up after the published attribution window closed (14 section 3.15).',
      'default_commitments', jsonb_build_array('C7'))
  )
);
